// Writes src/catalog.js: the files that LFM3 needs, with the SHA-256 of every
// piece. Run it after changing the graphs, ONNX Runtime or the models:
// npm run catalog
//
// It reads the models from models/ (see CONTRIBUTING.md). Pages get them from
// Hugging Face, always the same version.
import { createHash } from "node:crypto";
import { createReadStream, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pieceSize } from "../src/store.js";

const project = join(import.meta.dirname, "..");
const lfm =
  "https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/resolve/65693412fd6c53fe9bddcebf5e0a99fa08f2a870";
const dspark =
  "https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF/resolve/b97c93b75ee67b3dc0d59aa81f30026581e99475";

const model = (name, url) => ({ name, url, path: `models/${name}` });
const graph = (name) => ({ name, path: `graphs/${name}` });
const sets = {
  model: [
    {
      name: "engine.wasm", // ONNX Runtime.
      path: "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm",
    },
    graph("plain.onnx"),
    model("tokenizer.json", `${lfm}/tokenizer.json`),
    model("tokenizer_config.json", `${lfm}/tokenizer_config.json`),
    model("model_q4f16.onnx_data", `${lfm}/onnx/model_q4f16.onnx_data`),
  ],
  drafter: [
    graph("verify.onnx"),
    graph("dspark.onnx"),
    graph("dspark.json"),
    model("dspark-q4_0.gguf", `${dspark}/LFM3-1.7B-DSpark-Q4_0.gguf`),
  ],
};

async function describe({ name, url, path }) {
  const file = join(project, path);
  const pieces = [];
  const stream = createReadStream(file, { highWaterMark: pieceSize });
  for await (const piece of stream)
    pieces.push(createHash("sha256").update(piece).digest("hex"));
  return { name, url, size: statSync(file).size, pieces };
}

const catalog = {};
for (const [set, files] of Object.entries(sets))
  catalog[set] = await Promise.all(files.map(describe));
writeFileSync(
  join(project, "src/catalog.js"),
  `// Made by scripts/make-catalog.js.\nexport default ${JSON.stringify(catalog, null, 2)};\n`,
);
