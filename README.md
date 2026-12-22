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

## Try the demo

From a checkout with Node 24.2 or newer, run

```bash
npm ci
npm start
```

Open the local URL printed by Vite. Choose whether to use DSpark and start the
download. The browser checks the files and caches them. The button shows the
remaining download size. No Python, API key or local model files are needed.

- **Chat** streams replies. Press Enter to send, Shift+Enter for a new line,
  or Escape to stop. Copy a whole reply or just one code block. Fenced
  JavaScript, Python and JSON have light syntax highlighting.
- **Benchmark** runs three [fixed prompts](examples/chat/bench.js) for up to
  512 output tokens each in **Extended** or 128 in **Quick**. Results are
  separate for each length. Use **Change mode** and load again to fill the other column.
  The two modes share the downloaded LFM3 weights. Results stay in the tab.
  The benchmark uses its own prompts and leaves the conversation intact.

The time in milliseconds is the wait for the first generated token after the
model is ready. Speed counts the remaining tokens divided by the time from the
first to the last. Compare several runs with the tab in front. The drafter
adapts as it runs, and the two modes can produce different text.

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
1.5 GB in the memory of the graphics chip.

Tested in Chrome 159 on a Mac with an M4 and with Vite 8. **Not tested**: other
browsers, other systems, phones and other bundlers.

## Use it

Run it in a [worker](examples/chat/worker.js). Otherwise the page can freeze for a
moment while the model is loaded. The [demo](examples/chat) uses Svelte and
Marked for its interface. Neither is required by the engine.

A chat that goes on:

```js
const messages = [{ role: "system", content: "Answer briefly." }];
messages.push({ role: "user", content: "Why is the sky blue?" });

let answer;
for await (answer of lfm.chat(messages)) show(answer.content);

messages.push(answer, { role: "user", content: "And at sunset?" });
```

**[The API](docs/api.md)** has everything else: checking whether a device can run it,
showing the download, thinking first, tools, and keeping the files in your own way.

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
- **Fast reading of a few tokens.** ONNX Runtime needs as long for 4 tokens as for 9.
  This adds ways that are two to three times as fast. It changes one shader, so the
  version of `onnxruntime-web` is fixed.
- **Guessing only when it helps.** Both ways are measured while writing.

The drafter never decides: every token is LFM3's own choice. The text can still
differ now and then, where two words are nearly equally likely.
[More about that](docs/how-it-works.md#is-it-still-lfm3).

LFM3 is small, so it can be wrong. It knows 16 languages.

## Work on it

Run commands from the repository root. CI uses `npm ci` and `npm run check`.

| Command             | What it does                                                                        |
| ------------------- | ----------------------------------------------------------------------------------- |
| `npm start`         | Start the development server. `npm run dev` and `npm run example` also work         |
| `npm run build`     | Build the unminified demo into `dist/`                                              |
| `npm run serve`     | Build and preview locally. Use `npm run preview` to reuse an existing build         |
| `npm run check`     | Run lint, type checks, tests and the demo build                                     |
| `npm run lint`      | Check code and formatting                                                           |
| `npm run format`    | Apply automatic fixes and formatting                                                |
| `npm run typecheck` | Check the package’s TypeScript usage examples                                       |
| `npm test`          | Run the Node tests. The tokenizer integration test skips without local weights      |
| `npm run graphs`    | Regenerate the ONNX graphs and weight layouts with [uv](https://docs.astral.sh/uv/) |
| `npm run catalog`   | Recalculate file sizes and piece checksums                                          |

### Deploy the demo on Vercel

Import the repository with its root directory unchanged. [vercel.json](vercel.json)
selects Vite, `npm run build` and `dist/` as the static output. The demo needs no
server functions or environment variables. The browser downloads weights directly
from Hugging Face when the visitor chooses to load the model. The build includes
the graphs, WebAssembly engine and licence texts. Keep `models/` out of deployments.

### Rebuild the model files

The Python [graph generator](scripts/make-graphs.py) only runs when a maintainer
changes the ONNX graphs or weight layout. The generated files are checked in.
For normal development, installation and deployment, skip this section.

The graph and catalog commands use these files in `models/`.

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
docs/           the API, and how it works
examples/       the chat and benchmark demo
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
