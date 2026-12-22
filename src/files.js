// The files that LFM3 needs, and how to keep them on the device. A page can use
// this without the engine: to show how much there is to download, say.
import catalog from "./catalog.js";

export * from "./store.js";

// Written out one by one, so that bundlers find them.
const own = {
  "engine.wasm": new URL(
    "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm",
    import.meta.url,
  ),
  "plain.onnx": new URL("../graphs/plain.onnx", import.meta.url),
  "verify.onnx": new URL("../graphs/verify.onnx", import.meta.url),
  "dspark.onnx": new URL("../graphs/dspark.onnx", import.meta.url),
  "dspark.json": new URL("../graphs/dspark.json", import.meta.url),
};
const withAddress = (file) => ({
  ...file,
  url: file.url ?? own[file.name].href,
});

export const files = {
  model: catalog.model.map(withAddress),
  drafter: catalog.drafter.map(withAddress),
};

// Exactly what Lfm3.load will use, including only one of the target graphs.
export function filesFor({ drafter = true } = {}) {
  const unused = drafter ? "plain.onnx" : "verify.onnx";
  return [...files.model, ...(drafter ? files.drafter : [])].filter(
    ({ name }) => name !== unused,
  );
}
