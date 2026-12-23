// LFM3 with its tokenizer: messages go in, answers come out.
import { Tokenizer } from "@huggingface/tokenizers";
import { writeAnswer } from "./answer.js";
import {
  conversationIds,
  firstTurnEnd,
  readAnswer,
  thinkStart,
} from "./conversation.js";
import {
  download,
  files,
  filesFor,
  kept,
  namesIn,
  openStore,
  read,
  tidy,
} from "./files.js";
import { block } from "./guesses.js";
import { Model } from "./model.js";
import { Pace } from "./pace.js";

const roomForAnswer = 1024; // Tokens to keep free, of the 4096 it can hold.
const json = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

export class TooLongError extends RangeError {
  name = "TooLongError";
}

// Downloads what is missing, and returns how to read a file.
async function getAll(wanted, { onProgress, signal }) {
  const store = await openStore();
  await tidy(store, [...files.model, ...files.drafter]); // From older versions.
  const here = await namesIn(store);
  const total = wanted.reduce((sum, file) => sum + file.size, 0);
  let loaded = wanted.reduce((sum, file) => sum + kept(here, file), 0);
  onProgress?.({ loaded, total });
  for (const file of wanted) {
    signal?.throwIfAborted();
    if (kept(here, file) === file.size) continue;
    await download(store, file, {
      signal,
      onBytes: (bytes) => {
        loaded += bytes;
        onProgress?.({ loaded, total });
      },
    });
  }
  return (file) => read(store, file);
}

export class Lfm3 {
  #model;
  #tokenizer;
  #before = Promise.resolve(); // It does one thing at a time.
  #closing;

  constructor(model, tokenizer) {
    this.#model = model;
    this.#tokenizer = tokenizer;
  }

  static async load({ drafter = true, file, onProgress, signal } = {}) {
    signal?.throwIfAborted();
    const wanted = filesFor({ drafter });
    const get = file ?? (await getAll(wanted, { onProgress, signal }));
    // All at the same time: the big files go on while the tokenizer is made.
    const fetchPart = async (f) => {
      const bytes = await get(f);
      if (!(bytes instanceof Uint8Array) || bytes.length !== f.size)
        throw new RangeError(`Expected ${f.size} bytes for ${f.name}`);
      return bytes;
    };
    const parts = Object.fromEntries(wanted.map((f) => [f.name, fetchPart(f)]));
    const makeTokenizer = async () => {
      const [words, settings] = await Promise.all([
        parts["tokenizer.json"],
        parts["tokenizer_config.json"],
      ]);
      return new Tokenizer(json(words), json(settings));
    };
    const [engine, weights, graph, gguf, layout, drafterGraph, tokenizer] =
      await Promise.all([
        parts["engine.wasm"],
        parts["model_q4f16.onnx_data"],
        parts[drafter ? "verify.onnx" : "plain.onnx"],
        parts["dspark-q4_0.gguf"],
        parts["dspark.json"],
        parts["dspark.onnx"],
        makeTokenizer(),
      ]);
    signal?.throwIfAborted();
    const model = await Model.load({
      engine,
      graph,
      weights,
      drafter: drafter && { gguf, layout: json(layout), graph: drafterGraph },
    });
    const lfm = new Lfm3(model, tokenizer);
    try {
      signal?.throwIfAborted();
      await lfm.#warmUp();
      signal?.throwIfAborted();
      return lfm;
    } catch (error) {
      await lfm.dispose();
      throw error;
    }
  }

  // The graphics card prepares each kind of calculation the first time.
  async #warmUp() {
    const { ids } = this.#tokenizer.encode("One, two, three, four, five");
    // The prompt gives the first token, a single read gives the second,
    // and the third runs the drafter and verifies its guesses.
    const max = this.#model.drafter ? 6 : 2;
    for await (const _ of this.#model.write(ids, { max }));
    this.#model.pace = new Pace(); // Those times say nothing about later ones.
  }

  // Waits until what was asked before is done. Call the result when ready.
  async #turn() {
    if (this.#closing) throw new Error("Lfm3 has been disposed");
    const before = this.#before;
    const { promise, resolve } = Promise.withResolvers();
    this.#before = promise;
    await before;
    return resolve;
  }

  // Answers the last message. Each step gives the answer so far, and the last
  // one is the whole answer: a message to add to the others.
  async *chat(
    messages,
    { think = false, tools, maxTokens, signal, draftLength } = {},
  ) {
    signal?.throwIfAborted();
    if (
      maxTokens !== undefined &&
      (!Number.isSafeInteger(maxTokens) || maxTokens < 0)
    )
      throw new RangeError("maxTokens must be a non-negative integer");
    const done = await this.#turn();
    try {
      signal?.throwIfAborted();
      const model = this.#model;
      if (draftLength !== undefined) {
        if (
          !Number.isInteger(draftLength) ||
          draftLength < 2 ||
          draftLength > block
        )
          throw new RangeError(
            `draftLength must be an integer from 2 to ${block}`,
          );
        if (!model.drafter) throw new Error("draftLength requires DSpark");
      }
      const tokenizer = this.#tokenizer;
      const ids = conversationIds(
        tokenizer,
        { messages, tools, think },
        model.capacity - roomForAnswer,
      );
      if (!ids) throw new TooLongError("The last question is too long");
      // An answer begins with <think>, and </think> when it shouldn't think.
      const tokens = ids.slice(ids.lastIndexOf(thinkStart));
      const soFar = () => ({
        role: "assistant",
        ...readAnswer(tokenizer, tokens),
        tokens: [...tokens],
      });
      let empty = true;
      for await (const fresh of writeAnswer(model, ids, {
        think,
        max: maxTokens,
        signal,
        draftLength,
      })) {
        signal?.throwIfAborted();
        empty = false;
        tokens.push(...fresh);
        yield soFar();
        signal?.throwIfAborted();
      }
      signal?.throwIfAborted();
      if (empty) yield soFar();
    } finally {
      done();
    }
  }

  // Reads the instructions of a chat to come, so that its answer starts sooner:
  // `messages` begin with them, and `tools` are the same as later.
  async prepare(messages, { tools } = {}) {
    const done = await this.#turn();
    try {
      const ids = conversationIds(this.#tokenizer, { messages, tools });
      await this.#model.prepare(ids.slice(0, firstTurnEnd(ids)));
    } finally {
      done();
    }
  }

  // Frees the memory of the graphics card. It can't be used after that.
  dispose() {
    this.#closing ??= this.#before.then(() => {
      const model = this.#model;
      this.#model = this.#tokenizer = undefined;
      return model.dispose();
    });
    return this.#closing;
  }
}
