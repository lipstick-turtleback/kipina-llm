# Kipinä API

Start with the [installation and streaming example](../README.md#use-the-library).
The [TypeScript declarations](../src/index.d.ts) describe the public interface.
The [demo worker](../examples/chat/worker.js) shows a full conversation.

- [`findProblem()`](#device-support)
- [`Lfm3.load()`](#lfm3loadoptions)
- [`lfm.chat()`](#lfmchatmessages-options) and [tools](#tools)
- [`lfm.prepare()`](#lfmpreparemessages--tools-)
- [`lfm.dispose()`](#lfmdispose)
- [Your own download](#your-own-download)

## Device support

```js
import { findProblem } from "kipina-llm/support";

const problem = await findProblem();
```

The lightweight support entry point lets you check a device before fetching the
engine. It returns `undefined` when the required features are present. Loading
can still fail if GPU memory or browser storage runs out.

| Problem       | What it means                                                 |
| ------------- | ------------------------------------------------------------- |
| `insecure`    | Open the page over HTTPS or on localhost.                     |
| `no-webgpu`   | The browser does not expose WebGPU.                           |
| `no-graphics` | No GPU adapter is available. Check hardware acceleration.     |
| `no-16-bit`   | The adapter lacks `shader-f16`.                               |
| `too-small`   | The adapter must support a 132 MB buffer and storage binding. |

## `Lfm3.load(options)`

Returns a promise for a warmed-up engine. Progress includes bytes already
cached. At 100% the engine still needs to initialize the GPU sessions.

```js
import { Lfm3 } from "kipina-llm";

const lfm = await Lfm3.load({
  onProgress({ loaded, total }) {
    console.log(Math.floor((100 * loaded) / total) + "%");
  },
});
```

| Option       | What it does                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| `drafter`    | Defaults to `true`. Set to `false` to skip DSpark and save about 193 MB.                                |
| `onProgress` | Receives `{ loaded, total }` in bytes during the download.                                              |
| `signal`     | An `AbortSignal` cancels downloads or stops loading between stages. Saved chunks are reused.            |
| `file`       | Supply [your own file reader](#your-own-download) to bypass built-in downloading, caching and progress. |

## `lfm.chat(messages, options)`

Pass the conversation on each call. Append only the last snapshot to history.
Use the returned object unchanged so the engine can reuse its token IDs.

```js
const messages = [{ role: "system", content: "Answer briefly." }];
for (const content of ["Why is the sky blue?", "And at sunset?"]) {
  messages.push({ role: "user", content });
  let answer;
  for await (answer of lfm.chat(messages)) console.log(answer.content);
  messages.push(answer);
}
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

| Option        | What it does                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `draftLength` | With DSpark, set an integer from 2 to 9 for a fixed number of predictions per step. Omit for automatic verification and pauses. |
| `think`       | Ask for a reasoning step before the reply. Defaults to `false`.                                                                 |
| `tools`       | An array of [tool definitions](#tools) the model can request.                                                                   |
| `maxTokens`   | A non-negative integer, including thought tokens. Zero returns an empty answer.                                                 |
| `signal`      | Cancels generation. The stream throws the signal’s reason, usually an `AbortError`.                                             |

Each snapshot contains the following fields.

| Field     | What it is                                                                            |
| --------- | ------------------------------------------------------------------------------------- |
| `role`    | `"assistant"`                                                                         |
| `content` | Reply text so far.                                                                    |
| `thought` | Generated reasoning text, or an empty string.                                         |
| `call`    | Optional tool request with `name` and string-valued `args`.                           |
| `tokens`  | Token IDs, including template markers. Omit these if you edit or persist the message. |

For example, `lfm.chat(messages, { draftLength: 3, maxTokens: 512 })` asks
DSpark for three predictions at a time and caps the entire answer at 512 new
tokens. LFM3 still checks the predictions. A fixed length disables automatic
pauses for this answer only. Omit it for normal use or when loading with
`drafter: false`.

The input budget is **3,072 tokens** including the template, system message,
tool definitions and conversation. The engine drops the oldest complete turns
as needed. If the initial instructions, tools and latest turn still exceed the
budget, the stream throws `TooLongError` from `kipina-llm`. Shorten the input
and try again. Lowering `maxTokens` does not increase the input budget.

Each instance queues calls to `chat` and `prepare`. Finish or close a stream
before awaiting the next operation on that instance.

## Tools

LFM3 can request a tool. Your application decides which requests to execute.
Check the name and validate arguments before calling your implementation.
This example uses a local lookup and passes the result back to the model.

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

const messages = [
  { role: "user", content: "What is the weather in Helsinki?" },
];
const weather = new Map([["Helsinki", "Cloudy, 7 °C"]]);
let answer;
for await (answer of lfm.chat(messages, { tools })) {
  // Wait for the complete tool call.
}
messages.push(answer);

if (answer.call?.name === "get_weather") {
  const content = weather.get(answer.call.args.place) ?? "No data available";
  messages.push({ role: "tool", content });
  for await (answer of lfm.chat(messages, { tools }))
    console.log(answer.content);
}
```

## `lfm.prepare(messages, { tools })`

Precompute a shared system prompt while the user types.

```js
const instructions = { role: "system", content: "Answer briefly." };
await lfm.prepare([instructions]);
```

Reuse exactly the same instructions and tool definitions in `chat` to benefit.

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
import { Lfm3 } from "kipina-llm";
import { download, filesFor, openStore, read } from "kipina-llm/files";

const store = await openStore("my-models");
for (const file of filesFor()) await download(store, file);

const lfm = await Lfm3.load({ file: (file) => read(store, file) });
```

`filesFor()` selects only the files for the default engine. For LFM3 alone,
pass `{ drafter: false }` to both `filesFor` and `Lfm3.load`. A custom `file`
callback must return a `Uint8Array` of the requested size. The callback is
responsible for checking the contents. The built-in `download` does that for you.

Each file has a `name`, `url`, `size` and an array of SHA-256 hashes in `pieces`,
one per 8 MiB chunk. All
functions are described in [files.d.ts](../src/files.d.ts).

If your page has a Content-Security-Policy, it must allow `'wasm-unsafe-eval'` for
scripts, and connections to `https://huggingface.co`, `https://*.huggingface.co` and
`https://*.hf.co`.
