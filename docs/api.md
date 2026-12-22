# API

What the package offers. The types are in [index.d.ts](../src/index.d.ts), and
[examples/chat](../examples/chat) shows it at work.

- [`findProblem()`](#look-first-whether-it-can-run)
- [`Lfm3.load()`](#lfm3loadoptions)
- [`lfm.chat()`](#lfmchatmessages-options) and [tools](#tools)
- [`lfm.prepare()`](#lfmpreparemessages--tools-)
- [`lfm.dispose()`](#lfmdispose)
- [Your own download](#your-own-download)

## Look first whether it can run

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

## `Lfm3.load(options)`

| Option       | What it does                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `drafter`    | `false` leaves the drafter out. That saves 193 MB, but most answers are slower                               |
| `onProgress` | Gets `{ loaded, total }` in bytes during the download                                                        |
| `signal`     | An `AbortSignal` cancels downloads or stops loading between stages. Saved pieces are reused                  |
| `file`       | Gets each file in your own way: see [below](#your-own-download). Without it, the package downloads and keeps |

## `lfm.chat(messages, options)`

Answers the last message. Each step of the loop gives the answer so far, and the
last one is the whole answer. It is a message itself, so add it to the others:

```js
let answer;
for await (answer of lfm.chat(messages)) show(answer.content);

messages.push(answer, { role: "user", content: "And at sunset?" });
```

To stop early, leave the loop with `break` or pass an `AbortSignal`. A stop
button can cancel a running answer between GPU steps. Keep the last snapshot
if you want the partial answer. The engine is ready for another question once
the stream closes.

```js
const controller = new AbortController();
stopButton.onclick = () => controller.abort();
try {
  for await (const answer of lfm.chat(messages, {
    signal: controller.signal,
  })) {
    show(answer.content);
  }
} catch (error) {
  if (error !== controller.signal.reason) throw error;
} finally {
  stopButton.onclick = null;
}
```

| Option      | What it does                                                                        |
| ----------- | ----------------------------------------------------------------------------------- |
| `think`     | Lets it think first: better at sums and puzzles, but slower                         |
| `tools`     | What it may ask you to look up or do: see [below](#tools)                           |
| `maxTokens` | A non-negative integer, including thought tokens. Zero returns an empty answer.     |
| `signal`    | Cancels generation. The stream throws the signal’s reason, usually an `AbortError`. |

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

## Tools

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

## `lfm.prepare(messages, { tools })`

Reads the instructions of a chat to come, while nobody waits. Call it when the page
opens, or when someone starts to type:

```js
const instructions = { role: "system", content: "Answer briefly." };
await lfm.prepare([instructions]);
```

It only helps if the chat later begins with exactly the same instructions and
tools.

## `lfm.dispose()`

Waits for earlier work and releases GPU resources. Finish the stream or leave
its loop before awaiting disposal. Repeated calls share the same promise.
New calls to `prepare` or `chat` after disposal starts reject. End the worker to
release the rest of the runtime.

## Your own download

`kipina-llm/files` has the list of files, and what the package itself uses to
download and keep them. This way a page can show the download without loading the
engine, or keep other big files in the same way:

```js
import { download, filesFor, openStore, read } from "kipina-llm/files";

const store = await openStore("my-models");
for (const file of filesFor())
  await download(store, file, { onBytes: (bytes) => count(bytes) });

const lfm = await Lfm3.load({ file: (file) => read(store, file) });
```

`filesFor()` selects only the files for the default engine. For LFM3 alone,
pass `{ drafter: false }` to both `filesFor` and `Lfm3.load`. A custom `file`
callback must return a `Uint8Array` of the requested size. The callback is
responsible for checking the contents. The built-in `download` does that for you.

Each file has a `name`, `url`, `size` and the SHA-256 of its `pieces` of 8 MB. All
functions are described in [files.d.ts](../src/files.d.ts).

If your page has a Content-Security-Policy, it must allow `'wasm-unsafe-eval'` for
scripts, and connections to `https://huggingface.co`, `https://*.huggingface.co` and
`https://*.hf.co`.
