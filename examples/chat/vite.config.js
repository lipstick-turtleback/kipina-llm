import { readFileSync } from "node:fs";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    svelte({ configFile: false }),
    {
      name: "kipina-notices",
      apply: "build",
      generateBundle() {
        const license = readFileSync(
          new URL("../../LICENSE", import.meta.url),
          "utf8",
        );
        this.emitFile({
          type: "asset",
          fileName: "NOTICE.txt",
          source: `Kipinä
https://github.com/lipstick-turtleback/kipina-llm

The bundled graphs are modified by Kipinä for WebGPU inference and
speculative decoding. They are derived from Liquid AI's LFM3 1.7B
and DSpark. See lfm-open-license.txt for the model licence.

See dependencies.txt, onnxruntime.txt, onnxruntime-parts.txt and
tokenizers.txt for third-party notices.

${license}`,
        });
      },
    },
  ],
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
