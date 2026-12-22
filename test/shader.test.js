import assert from "node:assert/strict";
import test from "node:test";
import { half } from "../src/drafter-weights.js";
import { addShortReads } from "../src/short-reads.js";

// The parts of ONNX Runtime's shader that matter here.
const shader = (withSubgroups) =>
  `const KAVecSizeForBlock32 = 8u;
const kTileM : u32 = 32;
fn load_a() {} fn load_zero() {} // mat2x4<output_element_t>
var<workgroup> a_data_tile : array<f16, kTileM>;
fn main(${withSubgroups ? "sg_size : u32" : ""}) {
${withSubgroups ? "  let capped_sg_id = min(sg_id, kTileM - 1u);\n" : ""}  var results : array<acc_element_t, kTileM>;
  work(kTileM);
}
`.replace("fn load_a() {} fn load_zero() {}", "fn load_a( fn load_zero(");
const count = (text, part) => text.split(part).length - 1;

test("few rows get their own way through the shader", () => {
  const code = addShortReads(shader(true));
  for (const rows of [4, 6, 8, 10, 16])
    assert.ok(code.includes(`array<acc_element_t, ${rows}u>`));
  assert.equal(count(code, "sg_size == 32u"), 7);
  assert.equal(count(code, "{"), count(code, "}"));
  assert.ok(code.includes("work(kTileM)")); // Many rows go the usual way.
});

test("without subgroups nothing asks for them", () => {
  const code = addShortReads(shader(false));
  assert.ok(code.includes("array<acc_element_t, 4u>"));
  assert.ok(!code.includes("sg_") && !code.includes("subgroup"));
});

test("other shaders stay as they are", () => {
  assert.equal(addShortReads("fn main() {}"), "fn main() {}");
  const changed = shader(true)
    .replaceAll("results", "sums")
    .replace("let capped", "var capped");
  assert.equal(addShortReads(changed), changed);
});

test("numbers become 16-bit floats", () => {
  const view = new DataView(new ArrayBuffer(2));
  for (const n of [0, 1, -2, 0.5, 65504, 2 ** -14, 2 ** -24, 1 / 3]) {
    view.setUint16(0, half(n));
    const f = view.getUint16(0);
    const e = (f >> 10) & 31;
    const back =
      (f >> 15 ? -1 : 1) *
      (e
        ? 2 ** (e - 15) * (1 + (f & 1023) / 1024)
        : ((f & 1023) / 1024) * 2 ** -14);
    assert.ok(Math.abs(back - n) <= Math.abs(n) / 2048, `${n} became ${back}`);
  }
});

test("loading two copies of the package patches the GPU only once", async (t) => {
  class Device {
    createShaderModule({ code }) {
      return code;
    }
  }
  globalThis.GPUDevice = Device;
  t.after(() => {
    delete globalThis.GPUDevice;
  });
  for (const name of ["first", "second"]) {
    const { speedUpShortReads } = await import(`../src/short-reads.js?${name}`);
    speedUpShortReads();
  }
  const code = shader(true);
  assert.equal(new Device().createShaderModule({ code }), addShortReads(code));
});
