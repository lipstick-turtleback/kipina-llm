// Makes reading a few tokens at once fast.
//
// ONNX Runtime multiplies by 4-bit weights in tiles of 32 rows, one row per
// token. That suits long texts. With the drafter LFM3 checks about 5 tokens at
// a time, and then most of each tile is calculated only to be thrown away.
//
// This adds faster ways for few rows to that one shader. The numbers of rows
// have to be constants: with a variable the compiler can't unroll the loops,
// and the shader becomes four times slower instead of faster.
//
// It changes the text of a shader, so package.json asks for one exact version
// of onnxruntime-web. A shader that looks different is left as it is.

// 1. The same code with a smaller tile.
const tileSizes = [4, 6, 8, 10, 16];
const smallTile = (rows, body) =>
  `if (uniforms.M <= ${rows}u) {
${body.replaceAll("kTileM", `${rows}u`)}
} else `;

// 2. Faster still, on graphics cards that run 32 threads together: each thread
// holds a few numbers of the input and passes them to the others. The usual way
// is through shared memory, where all 128 threads of a tile have to wait for
// each other twice per step.
const together = 32;
const passedRows = [4, 5, 6, 7, 8, 9, 10];
const lines = (count, line) =>
  Array.from({ length: count }, (_, i) => line(i)).join("\n");

function passAround(rows) {
  // A row has 8 vectors in each block of 32 weights.
  const held = Math.ceil((rows * 8) / together);
  const vector = (row, i) => {
    const at = row * 8 + i;
    return `vec4<acc_element_t>(subgroupShuffle(held${Math.floor(at / together)}, ${at % together}u))`;
  };
  return `if (sg_size == ${together}u && uniforms.M <= ${rows}u) {
  let b_row = col + local_idx;
  var sums : array<acc_element_t, ${rows}>;
  for (var block_idx = 0u; block_idx < uniforms.n_blocks_per_col; block_idx++) {
    let a_col = block_idx * 8u + sg_id % 8u;
${lines(held, (i) => `    let held${i} = load_a(batch, ${(i * together) / 8}u + sg_id / 8u, a_col);`)}
    let scale = load_scale(b_row, block_idx);
    let zero_point = load_zero(b_row, block_idx, uniforms.N, uniforms.zero_blocks_per_col);
    let b_data = load_b(b_row, block_idx);
${lines(
  4,
  (part) => `    {
      let b = dequantize(b_data[${part}], zero_point, scale);
${lines(rows, (row) => `      sums[${row}] += dot(${vector(row, part * 2)}, vec4<acc_element_t>(b[0])) + dot(${vector(row, part * 2 + 1)}, vec4<acc_element_t>(b[1]));`)}
    }`,
)}
  }
${lines(rows, (row) => `  write_output(batch, ${row}u, b_row, output_element_t(sums[${row}]));`)}
} else `;
}

// Where the calculation starts, and what the code above it has to have.
const start = "  let capped_sg_id";
const startWithoutSubgroups = "  var results : array<acc_element_t, kTileM>;";
const needed = [
  "mat2x4<output_element_t>",
  "const KAVecSizeForBlock32 = 8u;",
  "sg_size",
  "fn load_a(",
  "fn load_zero(",
];

export function addShortReads(code) {
  if (!code.includes("var<workgroup> a_data_tile")) return code;
  const full = Number(/const kTileM : u32 = (\d+)/.exec(code)?.[1]);
  const passes = code.includes(start);
  const from = code.indexOf(passes ? start : startWithoutSubgroups);
  const to = code.lastIndexOf("}");
  if (!full || from < 0) return code;
  const body = code.slice(from, to);
  const ways = [
    ...(passes && needed.every((part) => code.includes(part))
      ? passedRows.map(passAround)
      : []),
    ...tileSizes
      .filter((rows) => rows < full)
      .map((rows) => smallTile(rows, body)),
  ];
  return `${code.slice(0, from)}${ways.join("")}{\n${body}\n}\n${code.slice(to)}`;
}

// Two copies of the package in one page must not patch the shader twice.
const installed = Symbol.for("kipina-llm.short-reads");
export function speedUpShortReads() {
  const original = GPUDevice.prototype.createShaderModule;
  if (original[installed]) return;
  GPUDevice.prototype.createShaderModule = function (descriptor) {
    return original.call(this, {
      ...descriptor,
      code: addShortReads(descriptor.code),
    });
  };
  GPUDevice.prototype.createShaderModule[installed] = true;
}
