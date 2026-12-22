# Kipinä

[![Check](https://github.com/lipstick-turtleback/kipina-llm/actions/workflows/check.yml/badge.svg)](https://github.com/lipstick-turtleback/kipina-llm/actions/workflows/check.yml)

**Run [LFM3 1.7B](https://huggingface.co/LiquidAI/LFM3-1.7B) by Liquid AI in the
browser**, on the graphics chip through WebGPU. No server, no key, and no internet
once it is downloaded. A second, small AI, the
[DSpark](https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF) drafter, guesses
the next words, and LFM3 checks several at once (speculative decoding). _Kipinä_ is
Finnish for “spark”.

```js
import { Lfm3 } from "kipina-llm";

const lfm = await Lfm3.load();
const messages = [{ role: "user", content: "Why is the sky blue?" }];

for await (const answer of lfm.chat(messages)) console.log(answer.content);
```

- **Fast**: 68 tokens a second alone and 83 with the drafter, on average on an M4.
  JSON reaches 200.
- **Downloads by itself**: 1.3 GB once, checked piece by piece and kept in the
  browser. An interrupted download goes on where it stopped.
- **Thinks and uses tools**, if you want it to.
- **Starts soon**: it can read your instructions before anyone asks. Then the
  first word comes after about 0.1 seconds.
- **Plain JavaScript** with types, and no build step.

[Apurini](https://apurini.vercel.app) is an app made with it. This is a project of
my own and not by Liquid AI.

## Install

```bash
npm install github:lipstick-turtleback/kipina-llm
```

It needs a bundler that understands `new URL("…", import.meta.url)`. With Vite, add
this to `vite.config.js`:

```js
export default {
  worker: { format: "es" },
  optimizeDeps: { exclude: ["kipina-llm", "onnxruntime-web"] },
};
```

It also needs a browser with WebGPU and 16-bit shader numbers, and room for about
1.5 GB in the memory of the graphics chip. Tested in Chrome 159 on a Mac with an M4 and with Vite 8. **Not
tested**: other browsers, other systems, phones and other bundlers.

## Use it

Run it in a [worker](examples/chat/worker.js). Otherwise the page can freeze for a
moment while the model is loaded. [examples/chat](examples/chat) is a whole chat in
three small files:

```bash
npm run example
```

### Look first whether it can run

```js
import { findProblem } from "kipina-llm/support";

const problem = await findProblem();
```

It gives nothing when all is well. Otherwise it is one of these:

| Problem       | What it means                                         |
| ------------- | ----------------------------------------------------- |
| `insecure`    | The address of the page must start with https://      |
| `no-webgpu`   | The browser has no WebGPU                             |
| `no-graphics` | It has, but found no graphics chip that it can use    |
| `no-16-bit`   | The graphics chip lacks 16-bit numbers (`shader-f16`) |
| `too-small`   | The graphics chip can't hold a model of this size     |

### `Lfm3.load(options)`

| Option       | What it does                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `drafter`    | `false` leaves the drafter out. That saves 193 MB, but most answers are slower                               |
| `onProgress` | Gets `{ loaded, total }` in bytes during the download                                                        |
| `signal`     | An `AbortSignal` that stops the download. The next one goes on from there                                    |
| `file`       | Gets each file in your own way: see [below](#your-own-download). Without it, the package downloads and keeps |

### `lfm.chat(messages, options)`

Answers the last message. Each step of the loop gives the answer so far, and the
last one is the whole answer. It is a message itself, so add it to the others:

```js
let answer;
for await (answer of lfm.chat(messages)) show(answer.content);

messages.push(answer, { role: "user", content: "And at sunset?" });
```

To stop early, leave the loop with `break`.

| Option      | What it does                                                                     |
| ----------- | -------------------------------------------------------------------------------- |
| `think`     | Lets it think first: better at sums and puzzles, but slower                      |
| `tools`     | What it may ask you to look up or do: see [below](#tools)                        |
| `maxTokens` | The most tokens to write, thoughts included. A token is a word or a part of one. |

An answer has:

| Field     | What it is                                                                         |
| --------- | ---------------------------------------------------------------------------------- |
| `role`    | `"assistant"`                                                                      |
| `content` | The text                                                                           |
| `thought` | What it thought before, or an empty text                                           |
| `call`    | The tool it wants, if any                                                          |
| `tokens`  | The same as numbers. With them the next answer starts sooner; they can be left out |

Messages have the `role` of `system`, `user`, `assistant` or `tool`. The first can
hold your instructions, as `system`. Up to 3,072 tokens fit, about 2,000 words.
When a chat gets longer, the oldest questions are left out, but never the
instructions. If the last question alone is too long, `chat` throws a
`TooLongError`.

It does one thing at a time. A second `chat` waits for the first.

### Tools

LFM3 can ask for a tool. Run it yourself, and give back what came of it:

```js
const tools = [
  {
    name: "get_weather",
    description: "The weather in a place",
    parameters: {
      type: "object",
      properties: { place: { type: "string" } },
      required: ["place"],
    },
  },
];

let answer;
for await (answer of lfm.chat(messages, { tools }));
messages.push(answer);

if (answer.call?.name === "get_weather") {
  const content = await weatherIn(answer.call.args.place);
  messages.push({ role: "tool", content });
  for await (answer of lfm.chat(messages, { tools })) show(answer.content);
}
```

### `lfm.prepare(messages, { tools })`

Reads the instructions of a chat to come, while nobody waits. Call it when the page
opens, or when someone starts to type:

```js
const instructions = { role: "system", content: "Answer briefly." };
await lfm.prepare([instructions]);
```

It only helps if the chat later begins with exactly the same instructions and
tools.

### `lfm.dispose()`

Frees the memory of the graphics chip. To be sure that all of it is free, also end
the worker.

### Your own download

`kipina-llm/files` has the list of files, and what the package itself uses to
download and keep them. This way a page can show the download without loading the
engine, or keep other big files in the same way:

```js
import { download, files, openStore, read } from "kipina-llm/files";

const store = await openStore("my-models");
for (const file of [...files.model, ...files.drafter])
  await download(store, file, { onBytes: (bytes) => count(bytes) });

const lfm = await Lfm3.load({ file: (file) => read(store, file) });
```

Each file has a `name`, `url`, `size` and the SHA-256 of its `pieces` of 8 MB. All
functions are described in [files.d.ts](src/files.d.ts).

If your page has a Content-Security-Policy, it must allow `'wasm-unsafe-eval'` for
scripts, and connections to `https://huggingface.co`, `https://*.huggingface.co` and
`https://*.hf.co`.

## How fast it is

Tokens a second on an M4 with 16 GB, in Chrome, without thinking first. A token
is a word or a part of one.

| Text                           | LFM3 alone | With the drafter |       |
| ------------------------------ | ---------: | ---------------: | ----: |
| Text into JSON                 |         70 |              202 | 2.9 × |
| A sum, step by step            |         63 |              124 | 2.0 × |
| Two-sentence summary           |         66 |              115 | 1.7 × |
| The months as a table          |         70 |               90 | 1.3 × |
| JavaScript with an explanation |         70 |               87 | 1.2 × |
| A polite email                 |         70 |               78 | 1.1 × |
| A story                        |         66 |               68 | 1.0 × |
| A packing list                 |         68 |               65 | 1.0 × |
| A translated sentence          |         67 |               55 | 0.8 × |

Over fourteen different texts it is 1.2 times as fast on average. It helps a lot
where the next words are easy to guess, and makes other texts up to a fifth
slower. These are one or two runs each: the same kind of text can come out some 10
tokens higher or lower.

## How it works

**[How the engine works](docs/how-it-works.md)** explains it in detail: how LFM3 is
built, how it runs on the graphics chip, how the drafter was added, and what each
step brought. In short:

- **Own graphs, published weights.** A model is a list of calculations, the graph,
  and its weights. The weights come unchanged from Hugging Face. The
  [graphs](graphs/README.md) are made here, 0.5 MB together.
- **The drafter guesses nine tokens at once.** There was no browser version of
  DSpark, so its weights are sorted into the layout of ONNX Runtime while loading.
- **Undoing without reading again.** LFM3 has layers that remember only the last 6
  tokens. After a wrong guess they have to go back too.
- **Fast reading of a few tokens.** ONNX Runtime needs as long for 4 tokens as for 9. This adds ways that are two to three times as fast. It changes one shader, so
  the version of `onnxruntime-web` is fixed.
- **Guessing only when it helps.** Both ways are measured while writing.

The drafter never decides: every token is LFM3's own choice. The text can still
differ now and then, where two words are nearly equally likely.
[More about that](docs/how-it-works.md#is-it-still-lfm3).

LFM3 is small, so it can be wrong. It knows 16 languages.

## Work on it

It needs Node 24 or newer.

| Command           | What it does                                                    |
| ----------------- | --------------------------------------------------------------- |
| `npm run example` | The example, with changes shown at once                         |
| `npm test`        | The tests                                                       |
| `npm run check`   | Everything that has to be right: lint, format, types, tests     |
| `npm run graphs`  | Makes the graphs again (needs [uv](https://docs.astral.sh/uv/)) |
| `npm run catalog` | Writes down the files to download and their checksums           |

The last two need the models in `models/`:

| File                                      | From                                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `model_q4f16.onnx`, `.onnx_data`          | [onnx-community/LFM3-1.7B-ONNX](https://huggingface.co/onnx-community/LFM3-1.7B-ONNX), in `onnx/`                     |
| `tokenizer.json`, `tokenizer_config.json` | the same place                                                                                                        |
| `dspark-q4_0.gguf`                        | [LiquidAI/LFM3-1.7B-DSpark-GGUF](https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF), `LFM3-1.7B-DSpark-Q4_0.gguf` |

Run `npm run catalog` after any change to the graphs or to ONNX Runtime. Files that
differ from the catalog are refused, and a test says so first.

```text
src/            the engine
graphs/         the changed graphs of LFM3 and the drafter
docs/           how it works
examples/       a small chat
scripts/        makes the graphs and the catalog
licences/       of what others made
test/           tests for Node's own test runner
```

## Related projects

All of them run on your own device, in the browser.

- [Lausu](https://lausu.vercel.app) ([code](https://github.com/lipstick-turtleback/lausu)): an app that reads Finnish and English texts aloud
- [Apurini](https://apurini.vercel.app): an app with a helper that answers questions without internet
- [Kaiku](https://github.com/lipstick-turtleback/kaiku-tts): Finnish and English speech as a package

## Licences

The code is [MIT](LICENSE). LFM3 and its drafter are under the
[LFM Open License v1.0](licences/lfm-open-license.txt), and so are what is made from
them: the graphs in `graphs/` and the chat template in `test/`. Companies with 10
million US dollars or more in yearly revenue need their own agreement with Liquid
AI.

ONNX Runtime is MIT, and the tokenizer of Hugging Face is Apache 2.0. Their texts
are in `licences/`. Publish these with your page.
