# Contributing to Kipinä

Use Node.js 24.2 or newer. Run `npm ci` at the repository root, then `npm start`.
You can work on the demo, run checks and build the package without model files or Python.

- [src/](src) contains the JavaScript engine and its public types. The [engine guide](docs/how-it-works.md#changing-it) maps features to source files.
- [examples/chat/](examples/chat) contains the Svelte demo. The [worker](examples/chat/worker.js) handles inference. Keep UI dependencies out of the engine.
- [test/](test) contains Node tests and [TypeScript usage examples](test/types.ts). For API changes, update the declarations, examples and [API reference](docs/api.md) together.

## Commands

CI uses `npm ci` and `npm run check`.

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

## Verify a change

Run `npm run check` before opening a pull request. The Node tests cover the
engine logic and file checksums. They do not run WebGPU inference. For changes
to the engine or demo, use `npm run serve` to check the built version in a browser.

1. Load a model, send a message, stop a reply, then send a follow-up.
2. Select **New chat** and check that all three suggestions change.
3. Run **Benchmark** with and without DSpark. Use the same output limit and keep
   the tab in the foreground. Record the DSpark draft length or Auto setting.
   Repeat runs and report the median for each prompt.

For bug reports, include the browser version, OS, GPU, DSpark setting, steps to
reproduce and any error text. Substitute a public prompt for private conversation
history. Include the benchmark length and actual output counts for speed reports.

## Check release contents

Run `npm pack --dry-run` to inspect the package. Expect the engine, type
declarations, graphs, docs, licence texts and package metadata. Keep weights,
screenshots, build output and local configuration out of the tarball.

Check `dist/` separately. It should include the page, worker, graphs, WebAssembly
binary, `NOTICE.txt`, `dependencies.txt` and files from [licences/](licences).
Test a fresh download on the intended host before announcing a deployment.

## Deploy the demo on Vercel

Import the repository with its root directory unchanged. [vercel.json](vercel.json)
selects Vite, `npm run build` and `dist/` as the static output. The demo needs no
server functions or environment variables. The browser downloads weights directly
from Hugging Face when the visitor chooses to load the model. The build includes
the graphs, WebAssembly engine and licence texts. Keep `models/` out of deployments.

## Rebuild the graphs and catalog

The Python [graph generator](scripts/make-graphs.py) only runs when a maintainer
changes the ONNX graphs or weight layout. The generated files are checked in.
For normal development, installation and deployment, skip this section.

Use the revisions pinned in [make-catalog.js](scripts/make-catalog.js). Place the files directly in the ignored `models/` directory, with the local names below.

| File                                        | From                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `model_q4f16.onnx`, `model_q4f16.onnx_data` | [onnx-community/LFM3-1.7B-ONNX](https://huggingface.co/onnx-community/LFM3-1.7B-ONNX), in `onnx/`                     |
| `tokenizer.json`, `tokenizer_config.json`   | Root of the same ONNX repository                                                                                      |
| `dspark-q4_0.gguf`                          | [LiquidAI/LFM3-1.7B-DSpark-GGUF](https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF), `LFM3-1.7B-DSpark-Q4_0.gguf` |

Run `npm run graphs` after changing the generator. Run `npm run catalog` after
changing the graphs, model revisions or ONNX Runtime. Commit the regenerated
files together. The catalog checks pin the bytes of the graphs and WebAssembly
runtime. If you update ONNX Runtime, also [check the shader optimization](docs/how-it-works.md#changing-it).
