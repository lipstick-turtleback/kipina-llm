// LFM3 with its tokenizer: messages go in, answers come out.
import { Tokenizer } from "@huggingface/tokenizers";
import { writeAnswer } from "./answer.js";
import {
  conversationIds,
  firstTurnEnd,
  fittingIds,
  readAnswer,
  thinkStart,
} from "./conversation.js";
import {
  download,
  files,
  kept,
  namesIn,
  openStore,
  read,
  tidy,
} from "./files.js";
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
  for (const file of wanted)
    await download(store, file, {
      signal,
      onBytes: (bytes) => {
        loaded += bytes;
        onProgress?.({ loaded, total });
      },
    });
  return (file) => read(store, file);
}

export class Lfm3 {
  #model;
  #tokenizer;
  #before = Promise.resolve(); // It does one thing at a time.

  static async load({ drafter = true, file, onProgress, signal } = {}) {
    // Each way to run it has its own graph.
    const unused = drafter ? "plain.onnx" : "verify.onnx";
    const wanted = [...files.model, ...(drafter ? files.drafter : [])].filter(
      ({ name }) => name !== unused,
    );
    const get = file ?? (await getAll(wanted, { onProgress, signal }));
    const lfm = new Lfm3();
    // All at the same time: the big files go on while the tokenizer is made.
    const parts = Object.fromEntries(
      wanted.map((f) => [f.name, Promise.resolve(get(f))]),
    );
    const makeTokenizer = async () => {
      const [words, settings] = await Promise.all([
        parts["tokenizer.json"],
        parts["tokenizer_config.json"],
      ]);
      lfm.#tokenizer = new Tokenizer(json(words), json(settings));
    };
    const [engine, weights, graph, gguf, layout, drafterGraph] =
      await Promise.all([
        parts["engine.wasm"],
        parts["model_q4f16.onnx_data"],
        parts[drafter ? "verify.onnx" : "plain.onnx"],
        parts["dspark-q4_0.gguf"],
        parts["dspark.json"],
        parts["dspark.onnx"],
        makeTokenizer(),
      ]);
    lfm.#model = await Model.load({
      engine,
      graph,
      weights,
      drafter: drafter && { gguf, layout: json(layout), graph: drafterGraph },
    });
    await lfm.#warmUp();
    return lfm;
  }

  // The graphics card prepares each kind of calculation the first time.
  async #warmUp() {
    const { ids } = this.#tokenizer.encode("One, two, three, four, five");
    for await (const _ of this.#model.write(ids, { max: 24 }));
    this.#model.pace = new Pace(); // Those times say nothing about later ones.
  }

  // Waits until what was asked before is done. Call the result when ready.
  async #turn() {
    const before = this.#before;
    const { promise, resolve } = Promise.withResolvers();
    this.#before = promise;
    await before;
    return resolve;
  }

  // Answers the last message. Each step gives the answer so far, and the last
  // one is the whole answer: a message to add to the others.
  async *chat(messages, { think = false, tools, maxTokens } = {}) {
    const done = await this.#turn();
    try {
      const model = this.#model;
      const tokenizer = this.#tokenizer;
      const ids = fittingIds(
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
      })) {
        empty = false;
        tokens.push(...fresh);
        yield soFar();
      }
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
  async dispose() {
    await this.#turn();
    await this.#model.dispose();
  }
}
