// A file that differs from the catalog in a single byte is refused. So a new
// version of ONNX Runtime, new graphs, or a formatter that touched one, must not go
// unnoticed: run npm run catalog.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import catalog from "../src/catalog.js";
import { files as offered, pieceSize } from "../src/files.js";

const project = join(import.meta.dirname, "..");
const files = [...catalog.model, ...catalog.drafter];
const engine =
  "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm";
const pathOf = ({ name, url }) =>
  name === "engine.wasm" ? engine : !url && `graphs/${name}`;

for (const file of files.filter(pathOf))
  test(`${file.name} is the one in the catalog`, () => {
    const bytes = readFileSync(join(project, pathOf(file)));
    assert.equal(bytes.length, file.size);
    file.pieces.forEach((hash, i) => {
      const from = i * pieceSize;
      const piece = bytes.subarray(from, from + pieceSize);
      assert.equal(createHash("sha256").update(piece).digest("hex"), hash);
    });
  });

test("the models come from one fixed version on Hugging Face", () => {
  const elsewhere = files.filter((f) => !pathOf(f));
  assert.equal(elsewhere.length, 4);
  for (const { url, size, pieces } of elsewhere) {
    assert.match(
      url,
      /^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}\//u,
    );
    assert.equal(pieces.length, Math.ceil(size / pieceSize));
  }
});

test("every file has an address", () => {
  const all = [...offered.model, ...offered.drafter];
  assert.equal(all.length, files.length);
  for (const { name, url } of all) assert.ok(URL.canParse(url), name);
  const { url } = all.find(({ name }) => name === "verify.onnx");
  assert.ok(readFileSync(new URL(url)).length > 1e5);
});
