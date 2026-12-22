import { defineConfig } from "vite";

export default defineConfig({
  worker: { format: "es" },
  build: { target: "esnext", outDir: "../../dist", emptyOutDir: true },
  // These find their files next to themselves, so they have to stay in place.
  optimizeDeps: { exclude: ["lfm3-webgpu", "onnxruntime-web"] },
  // Only here, where the package lies outside the folder of the page.
  server: { fs: { allow: ["../.."] } },
});
