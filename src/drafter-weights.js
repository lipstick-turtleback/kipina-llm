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

function codes(from, to) {
  for (let block = 0; block * blockSize < from.length; block++) {
    const source = block * blockSize + 2;
    const target = block * 16;
    for (let i = 0; i < 8; i++) {
      const a = from[source + 2 * i];
      const b = from[source + 2 * i + 1];
      to[target + i] = (a & 15) | ((b & 15) << 4);
      to[target + i + 8] = (a >> 4) | (b & 0xf0);
    }
  }
}

function scales(from, to) {
  for (let i = 0, o = 0; o < to.length; i += blockSize, o += 2) {
    to[o] = from[i];
    to[o + 1] = from[i + 1];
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
  codes,
  scales,
  f32(from, to) {
    const numbers = new Float32Array(from.slice().buffer);
    new Uint16Array(to.buffer, to.byteOffset, numbers.length).set(
      Array.from(numbers, half),
    );
  },
  bf16(from, to) {
    // The upper half of a 32-bit float.
    const upper = new Uint16Array(from.slice().buffer);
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
    );
  return result;
}
