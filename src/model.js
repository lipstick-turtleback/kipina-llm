// LFM3 on WebGPU. It writes one token at a time, or, with the drafter, checks
// several guessed tokens at once and keeps those it would have written itself.
import * as ort from "onnxruntime-web/webgpu";
import vocabulary from "../graphs/vocabulary.json" with { type: "json" };
import { drafterWeights } from "./drafter-weights.js";
import { block, chain } from "./guesses.js";
import { Pace } from "./pace.js";
import { speedUpShortReads } from "./short-reads.js";

const layers = 24;
const attention = new Set([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
const convState = 6;
const width = 2048;
const mask = 124893; // <|pad|> stands for a token to guess.
const taps = 5; // The layers of LFM3 that the drafter looks at.
const mouthful = 512; // Tokens of a long text to read at once.

const int64 = (...n) =>
  new ort.Tensor("int64", BigInt64Array.from(n, BigInt), [n.length]);
const int32 = (n) => new ort.Tensor("int32", Int32Array.of(n), [1]);
const range = (from, count) =>
  new ort.Tensor(
    "int64",
    BigInt64Array.from({ length: count }, (_, i) => BigInt(from + i)),
    [1, count],
  );
const row = (ids) =>
  new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]);
const empty = (...dims) =>
  new ort.Tensor(
    "float16",
    new Uint16Array(dims.reduce((a, b) => a * b)),
    dims,
  );

// Whether a text goes on after `start`.
const begins = (ids, start) =>
  ids.length > start.length && start.every((id, i) => id === ids[i]);

const open = (graph, externalData, gpuOutputs) =>
  ort.InferenceSession.create(graph, {
    executionProviders: ["webgpu"],
    externalData,
    preferredOutputLocation: gpuOutputs,
    graphOptimizationLevel: "all",
    logSeverityLevel: 3, // Errors only.
  });

export class Model {
  // `engine` is the WebAssembly file of ONNX Runtime. Without `drafter`, LFM3
  // writes alone.
  static async load({ engine, graph, weights, drafter, capacity = 4096 }) {
    speedUpShortReads();
    ort.env.wasm.numThreads = 1; // The graphics card does the work.
    ort.env.logLevel = "error";
    ort.env.wasm.wasmBinary = engine;
    const model = new Model();
    model.capacity = capacity;
    model.pace = new Pace();
    try {
      await model.#open(graph, weights, drafter);
      return model;
    } catch (error) {
      await model.dispose();
      throw error;
    }
  }

  buffers = [];

  async #open(graph, weights, drafter) {
    const target = { path: "model_q4f16.onnx_data", data: weights };
    const gpu = { features: "gpu-buffer" };
    for (let i = 0; i < layers; i++)
      if (attention.has(i))
        for (const part of ["key", "value"])
          gpu[`present.${i}.${part}`] = "gpu-buffer";
      else gpu[`present_conv.${i}`] = "gpu-buffer";
    if (!drafter) delete gpu.features;
    this.target = await open(graph, [target], gpu);
    if (drafter) {
      const own = {
        path: "drafter.bin",
        data: drafterWeights(drafter.gguf, drafter.layout),
      };
      const past = {};
      for (let i = 0; i < 5; i++)
        for (const part of ["key", "value"])
          past[`present.${i}.${part}`] = "gpu-buffer";
      this.drafter = await open(drafter.graph, [own], past);
    }
    const device = await ort.env.webgpu.device;
    this.device = device;

    // Both sessions use this table for token lookup and for output scores.
    // Fill each buffer once. The graphs reshape it without copying it.
    this.words = {};
    for (const { name, dataType, rows, columns, offset, size } of vocabulary) {
      const buffer = device.createBuffer({
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        mappedAtCreation: true,
      });
      this.buffers.push(buffer);
      new Uint8Array(buffer.getMappedRange()).set(
        weights.subarray(offset, offset + size),
      );
      buffer.unmap();
      this.words[name] = ort.Tensor.fromGpuBuffer(buffer, {
        dataType,
        dims: [rows, columns],
      });
    }
    // Attention overwrites rejected tokens in the same fixed buffers.
    this.memory = {};
    for (const i of attention)
      for (const part of ["key", "value"]) {
        const dims = [1, 4, this.capacity, 128];
        const buffer = device.createBuffer({
          size: 4 * this.capacity * 128 * 2,
          usage:
            GPUBufferUsage.STORAGE |
            GPUBufferUsage.COPY_SRC |
            GPUBufferUsage.COPY_DST,
        });
        this.buffers.push(buffer);
        this.memory[`${i}.${part}`] = ort.Tensor.fromGpuBuffer(buffer, {
          dataType: "float16",
          dims,
        });
      }
    this.#empty();
  }

  // What it remembers of a text apart from the fixed buffers. These are never
  // changed, only replaced, so keeping them is enough to come back later.
  kept = []; // Places to come back to, each one further than the one before.

  #tensors({ conv, past, unseen }) {
    return [
      ...Object.values(conv),
      ...Object.values(past),
      ...unseen.map((part) => part.features),
    ];
  }

  // Frees what no kept place needs.
  #free(...tensors) {
    const needed = new Set(this.kept.flatMap((place) => this.#tensors(place)));
    for (const t of tensors) if (!needed.has(t)) t.dispose();
  }

  #keep() {
    if (this.kept.some((place) => place.seen.length === this.length)) return;
    // The first place and the newest are enough.
    const old = this.kept.splice(1);
    const { conv, convEnd, past } = this;
    this.kept.push({
      seen: [...this.seen],
      conv: { ...conv },
      convEnd,
      past: { ...past },
      unseen: [...this.unseen],
    });
    const now = new Set(this.#tensors(this));
    this.#free(
      ...old
        .flatMap((place) => this.#tensors(place))
        .filter((t) => !now.has(t)),
    );
  }

  // Goes back to the last kept place that `ids` begins with, or to the start.
  #comeBack(ids) {
    const old = [this, ...this.kept].flatMap((place) => this.#tensors(place));
    this.kept = this.kept.filter((place) => begins(ids, place.seen));
    const place = this.kept.at(-1);
    if (place) {
      this.seen = [...place.seen];
      this.conv = { ...place.conv };
      this.convEnd = place.convEnd;
      this.past = { ...place.past };
      this.unseen = [...place.unseen];
      this.#free(...new Set(old));
    } else {
      for (const t of new Set(old)) t.dispose();
      this.#empty();
    }
  }

  #empty() {
    this.seen = []; // The tokens read so far.
    this.conv = {};
    for (let i = 0; i < layers; i++)
      if (!attention.has(i)) this.conv[i] = empty(1, convState, width);
    this.convEnd = convState;
    this.unseen = []; // Accepted tokens that the drafter has not seen yet.
    this.past = {};
    if (this.drafter)
      for (let i = 0; i < 5; i++)
        for (const part of ["key", "value"])
          this.past[`${i}.${part}`] = empty(1, 4, 0, 128);
  }

  async dispose() {
    const places = this.seen ? [this, ...this.kept] : [];
    for (const t of new Set(places.flatMap((place) => this.#tensors(place))))
      t.dispose();
    for (const buffer of this.buffers) buffer.destroy();
    try {
      await this.target?.release();
    } finally {
      await this.drafter?.release();
    }
  }

  get length() {
    return this.seen.length;
  }

  // Reads tokens. Returns what comes after each of the last `answers` ones.
  async read(ids, answers = 1) {
    const total = this.length + ids.length;
    if (total > this.capacity) throw new RangeError("The text is too long");
    const feeds = {
      ...this.words,
      input_ids: row(ids),
      num_logits_to_keep: new ort.Tensor(
        "int64",
        BigInt64Array.of(BigInt(answers)),
        [],
      ),
      last_position: int32(total - 1),
      total_length: int32(total),
    };
    const fetches = { next: null };
    if (this.drafter) {
      feeds.conv_from = int64(this.convEnd - convState);
      feeds.conv_to = int64(this.convEnd);
      fetches.features = null;
    }
    for (const [name, tensor] of Object.entries(this.memory)) {
      feeds[`past_key_values.${name}`] = tensor;
      fetches[`present.${name}`] = tensor;
    }
    for (const [i, tensor] of Object.entries(this.conv)) {
      feeds[`past_conv.${i}`] = tensor;
      fetches[`present_conv.${i}`] = null;
    }
    const results = await this.target.run(feeds, fetches);
    this.#free(...Object.values(this.conv));
    for (const i of Object.keys(this.conv)) {
      this.conv[i] = results[`present_conv.${i}`];
    }
    this.features = results.features;
    this.reading = ids;
    return results.next.data;
  }

  // Keeps the first `count` tokens of the last read, and forgets the others.
  accept(count) {
    this.seen.push(...this.reading.slice(0, count));
    if (this.drafter) this.unseen.push({ features: this.features, count });
    this.convEnd = this.drafter ? convState + count : convState;
  }

  // Puts what LFM3 thought of the unseen tokens in one tensor.
  #gather() {
    if (this.unseen.length === 1) return this.unseen[0];
    const count = this.unseen.reduce((sum, part) => sum + part.count, 0);
    const size = width * taps * 2;
    const buffer = this.device.createBuffer({
      size: count * size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const encoder = this.device.createCommandEncoder();
    let to = 0;
    for (const part of this.unseen) {
      const bytes = part.count * size;
      encoder.copyBufferToBuffer(part.features.gpuBuffer, 0, buffer, to, bytes);
      to += bytes;
    }
    this.device.queue.submit([encoder.finish()]);
    this.#free(...this.unseen.map((part) => part.features));
    const features = ort.Tensor.fromGpuBuffer(buffer, {
      dataType: "float16",
      dims: [1, count, width * taps],
      dispose: () => buffer.destroy(),
    });
    return { features, count };
  }

  // Guesses what follows `token`.
  async guess(token, length = block) {
    const { features, count } = this.#gather();
    this.unseen = [];
    const feeds = {
      ...this.words,
      features,
      accepted: int64(count),
      context_positions: range(this.length - count, count),
      block: row([token, ...Array(length - 1).fill(mask)]),
      block_positions: range(this.length, length),
    };
    for (const [name, tensor] of Object.entries(this.past))
      feeds[`past.${name}`] = tensor;
    const results = await this.drafter.run(feeds);
    this.#free(features, ...Object.values(this.past));
    for (const name of Object.keys(this.past)) {
      this.past[name] = results[`present.${name}`];
    }
    return results;
  }

  // Reads a text and returns the first token after it. A text that goes on
  // where the last one ended, as in a conversation, is read from there. `keep`
  // are lengths of the text to come back to when another text begins the same.
  async #start(ids, keep, signal) {
    if (!begins(ids, this.seen)) this.#comeBack(ids);
    let next;
    while (this.length < ids.length) {
      signal?.throwIfAborted();
      const stops = keep.filter((length) => length > this.length);
      const end = Math.min(this.length + mouthful, ids.length, ...stops);
      const part = ids.slice(this.length, end);
      [next] = await this.read(part);
      this.accept(part.length);
      if (keep.includes(this.length)) this.#keep();
    }
    return next;
  }

  // Reads the beginning of texts to come, so that they start sooner.
  async prepare(ids) {
    if (
      this.kept.some(
        ({ seen }) =>
          seen.length === ids.length && seen.every((id, i) => id === ids[i]),
      )
    )
      return;
    await this.#start(ids, [ids.length]);
  }

  // Writes what follows the text, a few tokens at a time, up to `max` tokens or
  // the token `stop`, which it leaves out.
  async *write(
    ids,
    { max = Infinity, stop, keep = [], signal, draftLength } = {},
  ) {
    let left = Math.min(max, this.capacity - ids.length - block - 1);
    if (left <= 0) return;
    let fresh = [await this.#start(ids, keep, signal)];
    for (;;) {
      signal?.throwIfAborted();
      const ended = fresh.at(-1) === stop;
      if (ended) fresh.pop();
      if (fresh.length) yield fresh;
      left -= fresh.length;
      if (ended || left <= 0) return;
      signal?.throwIfAborted();
      fresh = await this.#step(fresh.at(-1), stop, left, draftLength);
    }
  }

  async #step(token, stop, left, draftLength) {
    // A fixed length bypasses the scheduler without changing its estimates.
    const pace = draftLength === undefined ? this.pace : null;
    const start = performance.now();
    if (!this.drafter || left === 1 || (pace && !pace.guessing)) {
      const [next] = await this.read([token]);
      this.accept(1);
      pace?.wroteAlone(performance.now() - start);
      return [next];
    }
    const { guesses, chances } = chain(await this.guess(token, draftLength));
    const checked = Math.min(left - 1, draftLength ?? pace.best(chances));
    const middle = performance.now();
    const ids = [token, ...guesses.slice(0, checked)];
    const answers = await this.read(ids, ids.length);
    let right = 0;
    while (
      right < checked &&
      guesses[right] === answers[right] &&
      answers[right] !== stop
    )
      right++;
    this.accept(right + 1);
    pace?.wroteWithGuesses({
      checked,
      words: right + 1,
      guessTime: middle - start,
      readTime: performance.now() - middle,
    });
    return [...answers.slice(0, right + 1)];
  }
}
