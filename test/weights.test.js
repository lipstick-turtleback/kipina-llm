import assert from "node:assert/strict";
import test from "node:test";
import layout from "../graphs/dspark.json" with { type: "json" };
import vocabulary from "../graphs/vocabulary.json" with { type: "json" };
import { drafterWeights } from "../src/drafter-weights.js";
import { files } from "../src/files.js";

test("Q4 codes and scales match a byte-at-a-time conversion on unaligned input", () => {
  const blocks = 256;
  const bytes = blocks * 18;
  const gguf = Buffer.alloc(bytes + 13).subarray(3);
  const from = 4;
  const to = 8;
  const scales = to + blocks * 16 + 16;
  const size = scales + blocks * 2;
  const expected = new Uint8Array(size);
  for (let i = 0; i < bytes; i++)
    gguf[from + i] = (i * 73 + Math.floor(i / 17)) & 255;
  for (let block = 0; block < blocks; block++) {
    const start = from + block * 18;
    expected.set(gguf.subarray(start, start + 2), scales + block * 2);
    for (let i = 0; i < 8; i++) {
      const a = gguf[start + 2 + i * 2];
      const b = gguf[start + 3 + i * 2];
      expected[to + block * 16 + i] = (a & 15) | ((b & 15) << 4);
      expected[to + block * 16 + i + 8] = (a >> 4) | (b & 240);
    }
  }
  assert.deepEqual(
    drafterWeights(gguf, {
      size,
      parts: [{ kind: "q4", from, bytes, to, scales, length: blocks * 16 }],
    }),
    expected,
  );
});

test("float conversions only read the requested slice of a Buffer", () => {
  const gguf = Buffer.alloc(32);
  gguf.writeFloatLE(1, 9);
  gguf.writeUInt16LE(0xc000, 13);
  const parts = [
    { kind: "f32", from: 9, bytes: 4, to: 0, length: 2 },
    { kind: "bf16", from: 13, bytes: 2, to: 2, length: 2 },
  ];
  assert.deepEqual(
    drafterWeights(gguf, { size: 4, parts }),
    Uint8Array.of(0, 60, 0, 192),
  );
});

test("the vocabulary and drafter layouts fit the published weights", () => {
  const weights = files.model.find((f) => f.name.endsWith(".onnx_data"));
  const drafter = files.drafter.find((f) => f.name.endsWith(".gguf"));
  for (const { dataType, rows, columns, offset, size } of vocabulary) {
    assert.equal(size, rows * columns * (dataType === "float16" ? 2 : 1));
    assert.ok(offset + size <= weights.size);
  }
  let end = 0;
  for (const part of layout.parts) {
    assert.ok(part.to >= end);
    if (part.bytes) assert.ok(part.from + part.bytes <= drafter.size);
    end = part.to + part.length;
    if (part.kind === "q4") {
      assert.equal(part.length, (part.bytes / 18) * 16);
      assert.ok(part.scales >= end);
      end = part.scales + (part.bytes / 18) * 2;
    }
  }
  assert.ok(end <= layout.size);
});
