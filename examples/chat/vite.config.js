import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [svelte({ configFile: false })],
  publicDir: "../../licences",
  worker: { format: "es" },
  build: {
    target: "esnext",
    outDir: "../../dist",
    emptyOutDir: true,
    minify: false,
    cssMinify: false,
    license: { fileName: "dependencies.txt" },
  },
  // These find their files next to themselves, so they have to stay in place.
  optimizeDeps: { exclude: ["kipina-llm", "onnxruntime-web"] },
  server: {
    fs: { allow: ["../../src", "../../graphs", "../../node_modules", "."] },
  },
});
