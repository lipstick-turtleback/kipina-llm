# Kipinä

[![Check](https://github.com/lipstick-turtleback/kipina-llm/actions/workflows/check.yml/badge.svg)](https://github.com/lipstick-turtleback/kipina-llm/actions/workflows/check.yml)

**Run [Liquid AI’s LFM3 1.7B](https://huggingface.co/LiquidAI/LFM3-1.7B) in a browser tab with WebGPU.**
Kipinä is a JavaScript library with TypeScript declarations and a Svelte demo.
It streams replies, supports tool calls and can use a second model,
[DSpark](https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF), to predict several
tokens at a time. LFM3 checks each prediction before accepting it.

[Try the demo](#try-the-demo) · [Use the library](#use-the-library) · [Benchmark](#benchmark) · [API](docs/api.md) · [Engine internals](docs/how-it-works.md)

| [Chat](.github/screenshots/chat.png)                                                                                      | [Benchmark](.github/screenshots/benchmark.png)                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [![Kipinä answering with a highlighted JSON array of cities](.github/screenshots/chat.png)](.github/screenshots/chat.png) | [![Throughput and first-token latency with and without DSpark](.github/screenshots/benchmark.png)](.github/screenshots/benchmark.png) |

## Try the demo

Use Node.js 24.2 or newer and a browser with WebGPU and `shader-f16`.
The demo checks your GPU before starting a download. Tested with Chrome 159
on an Apple M4 with 16 GB of memory. Other devices and browsers may behave differently.

```sh
git clone https://github.com/lipstick-turtleback/kipina-llm.git
cd kipina-llm
npm ci
npm start
```

Open the localhost URL printed by Vite. Choose whether to use DSpark and
select **Download model**. Allow **1.33 GB** for the default download or
**1.13 GB** for LFM3 alone. Both modes reuse the same LFM3 weights.

Each [new chat](.github/screenshots/start.png) suggests three tasks drawn from
[30 prompts](examples/chat/ideas.js). Choose one to edit it, or type your own.
**Enter** sends, **Shift+Enter** adds a line and **Escape** stops generation.
Copy a full reply or a single code block. The demo highlights JavaScript, Python and JSON.

### What stays on your device

- The demo runs inference in a [Web Worker](examples/chat/worker.js). Prompts and
  replies stay in tab memory. Refreshing clears the conversation and benchmark results.
- The browser fetches model files from Hugging Face when you choose to load them.
  It verifies each 8 MiB chunk against a pinned SHA-256 digest and keeps completed
  chunks in Cache Storage. Retry an interrupted download to resume.
- **Unload** releases the worker and keeps the model files. To reclaim disk space,
  remove the `kipina-llm` cache for this site. An open, loaded tab can generate
  offline. Reopening the demo still requires access to the page and its assets.

## Use the library

Install from GitHub in a browser project. The engine runs independently of the demo UI.

```sh
npm install github:lipstick-turtleback/kipina-llm
```

Use a bundler that resolves assets relative to `import.meta.url`. With Vite 8,
merge these settings into `vite.config.js`.

```js
export default {
  worker: { format: "es" },
  optimizeDeps: { exclude: ["kipina-llm", "onnxruntime-web"] },
};
```

Run this in a browser module on HTTPS or localhost. Each iteration yields the
**whole reply so far**, so replace the displayed text on each update.

```js
import { Lfm3, findProblem } from "kipina-llm";

const problem = await findProblem();
if (problem) throw new Error(problem);

const output = document.body.appendChild(document.createElement("pre"));
const lfm = await Lfm3.load();
try {
  const messages = [{ role: "user", content: "Why are sunsets red?" }];
  for await (const answer of lfm.chat(messages)) {
    output.textContent = answer.content;
  }
} finally {
  await lfm.dispose();
}
```

For an interactive app, keep one instance across turns and load it in a
[worker](examples/chat/worker.js) to keep the page responsive.
The [API reference](docs/api.md) covers conversation history, cancellation,
tool calls, download progress and custom storage. See the [device checks](docs/api.md#device-support)
if the model fails to load.

## Benchmark

Choose **Benchmark** and run **Extended** for up to 512 output tokens per task
or **Quick** for 128. Use **Change mode** and load again to fill the second
column. Both output limits use the same [three fixed prompts](examples/chat/bench.js)
and keep separate results. Select a row to read its prompt.

With DSpark loaded, use the dropdown in the table to switch between **Auto**
and **2–9 draft tokens**. Run a second setting to see the
[comparison table](.github/screenshots/draft-lengths.png). You can switch
lengths without reloading. The selection also applies to chat.
Auto adjusts how many guesses to check and when to pause. Fixed sizes change
the number of predictions DSpark computes at each step and disable pauses.
The [API](docs/api.md#lfmchatmessages-options) exposes this as `draftLength`.

| Extended task                        | LFM3 alone | DSpark Auto |
| ------------------------------------ | ---------: | ----------: |
| Weather readings as JSON             |   67 tok/s |    94 tok/s |
| Library lending system in JavaScript |   67 tok/s |    57 tok/s |
| Short story                          |   67 tok/s |    54 tok/s |

Medians of three runs per mode in headless Chrome 159 on an Apple M4, using local
copies of the model files. All 18 replies reached 512 tokens. Screenshots show
individual runs. The timer starts after loading. **Time to first token** includes reading
the prompt. **Tokens per second** measures generation after that first token.
A run measures speed only. It can stop in the middle of an answer.

DSpark saves work when LFM3 accepts several predictions together. It can also
slow generation when many guesses miss. Repeat runs in the foreground on the
target device. The [engine guide](docs/how-it-works.md) explains how Kipinä
[adapts to the workload](docs/how-it-works.md#deciding-when-to-guess) and
[why the two modes can produce different text](docs/how-it-works.md#is-it-still-lfm3).

## Development

- `npm run check` runs lint, formatting checks, type checks, tests and a production build.
- `npm run serve` builds the demo and previews it locally.
- [Contributing](CONTRIBUTING.md) covers all commands, [Vercel deployment](CONTRIBUTING.md#deploy-the-demo-on-vercel)
  and regenerating the [ONNX graphs](graphs/README.md). Python is only used by the graph generator.

## Credits and licences

_Kipinä_ means “spark” in Finnish. This is an independent project by
[Ruslan Zhovtonoha](https://www.linkedin.com/in/rs-js/).
[Apurini](https://apurini.vercel.app) uses Kipinä. Related projects include
[Lausu](https://lausu.vercel.app) for reading text aloud and
[Kaiku](https://github.com/lipstick-turtleback/kaiku-tts) for speech synthesis.

- Kipinä’s code is available under the [MIT licence](LICENSE).
- Liquid AI’s LFM3 and DSpark, the [modified graphs](graphs/README.md) and
  the test chat template are covered by the [LFM Open License v1.0](licences/lfm-open-license.txt).
  Review sections 4 and 5 for redistribution and commercial use.
- [ONNX Runtime](licences/onnxruntime.txt), its [third-party notices](licences/onnxruntime-parts.txt)
  and [Hugging Face Tokenizers](licences/tokenizers.txt) have separate licence texts.
  The demo build includes copies in `dist/`.
