// Whether LFM3 can run here. It is worth asking before a big download.
const biggestPart = 132e6; // Bytes: LFM3's vocabulary, in one piece.

// Returns nothing when all is well, or what is missing.
export async function findProblem() {
  if (!globalThis.isSecureContext) return "insecure";
  if (!navigator.gpu) return "no-webgpu";
  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) return "no-graphics";
  if (!adapter.features.has("shader-f16")) return "no-16-bit";
  const { maxStorageBufferBindingSize, maxBufferSize } = adapter.limits;
  if (Math.min(maxStorageBufferBindingSize, maxBufferSize) < biggestPart)
    return "too-small";
}
