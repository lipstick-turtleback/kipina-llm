// Makes the drafter's weights for ONNX Runtime from Liquid's GGUF file. Both
// keep 32 numbers of 4 bits per scale, but GGUF puts the scale (2 bytes) in
// front of its 16 bytes of numbers, and orders the numbers differently: byte i
// holds numbers i and i + 16, where ONNX has 2i and 2i + 1.
const blockSize = 18;

const toHalf = new DataView(new ArrayBuffer(4));
export function half(number) {
  toHalf.setFloat32(0, number);
  const bits = toHalf.getUint32(0);
  const sign = (bits >>> 16) & 0x8000;
  const exponent = ((bits >>> 23) & 0xff) - 112;
  const fraction = bits & 0x7fffff;
  if (exponent >= 31) return sign | 0x7c00;
  if (exponent <= 0) {
    if (exponent < -10) return sign;
    const shift = 14 - exponent;
    const whole = fraction | 0x800000;
    return sign | ((whole + (1 << (shift - 1))) >>> shift);
  }
  // A carry from rounding moves into the exponent, as it should.
  return (
    sign + ((exponent << 10) | (fraction >>> 13)) + ((fraction >>> 12) & 1)
  );
}

// Four GGUF bytes hold weights [0,16,1,17,2,18,3,19], low nibble first.
// Swap the middle nibbles of each pair of bytes, then the middle bytes.
// The two halves now hold [0,1,2,3] and [16,17,18,19].
function unpack(x) {
  // XOR finds the differing bits. Flip them in both places to swap.
  const nibbles = (x ^ (x >>> 4)) & 0x00f000f0;
  const y = x ^ nibbles ^ (nibbles << 4);
  const bytes = (y ^ (y >>> 8)) & 0xff00;
  return y ^ bytes ^ (bytes << 8);
}

function q4(from, to, scales) {
  // Blocks are 18 bytes apart, so 32-bit loads can be unaligned.
  const input = new DataView(from.buffer, from.byteOffset, from.length);
  const codes = new DataView(to.buffer, to.byteOffset, to.length);
  const factors = new DataView(to.buffer, scales);
  for (
    let i = 0, o = 0, s = 0;
    i < from.length;
    i += blockSize, o += 16, s += 2
  ) {
    factors.setUint16(s, input.getUint16(i, true), true);
    const a = unpack(input.getUint32(i + 2, true));
    const b = unpack(input.getUint32(i + 6, true));
    const c = unpack(input.getUint32(i + 10, true));
    const d = unpack(input.getUint32(i + 14, true));
    codes.setUint32(o, (a & 0xffff) | (b << 16), true);
    codes.setUint32(o + 4, (c & 0xffff) | (d << 16), true);
    codes.setUint32(o + 8, (a >>> 16) | (b & 0xffff0000), true);
    codes.setUint32(o + 12, (c >>> 16) | (d & 0xffff0000), true);
  }
}

const base = 1_000_000;
function rope(to, wave) {
  const view = new Uint16Array(to.buffer, to.byteOffset, to.length / 2);
  const width = 64;
  const turns = Array.from({ length: width }, (_, i) => base ** (-i / width));
  for (let p = 0; p * width < view.length; p++)
    for (let i = 0; i < width; i++)
      view[p * width + i] = half(wave(p * turns[i]));
}

const make = {
  q4,
  f32(from, to) {
    const numbers = new Float32Array(new Uint8Array(from).buffer);
    new Uint16Array(to.buffer, to.byteOffset, numbers.length).set(
      Array.from(numbers, half),
    );
  },
  bf16(from, to) {
    // The upper half of a 32-bit float.
    const upper = new Uint16Array(new Uint8Array(from).buffer);
    const numbers = new Float32Array(
      Uint32Array.from(upper, (n) => n << 16).buffer,
    );
    new Uint16Array(to.buffer, to.byteOffset, numbers.length).set(
      Array.from(numbers, half),
    );
  },
  eights: (_, to) => to.fill(0x88),
  cos: (_, to) => rope(to, Math.cos),
  sin: (_, to) => rope(to, Math.sin),
};

export function drafterWeights(gguf, { size, parts }) {
  const result = new Uint8Array(size);
  for (const part of parts)
    make[part.kind](
      part.bytes && gguf.subarray(part.from, part.from + part.bytes),
      result.subarray(part.to, part.to + part.length),
      part.scales,
    );
  return result;
}
