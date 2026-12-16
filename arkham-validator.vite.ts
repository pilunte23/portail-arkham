import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  build: {
    lib: {
      entry: path.resolve(import.meta.dirname, "src/arkham-validator.ts"),
      formats: ["es"],
      fileName: () => "arkham-validator.js",
    },
    outDir: "validator-dist",
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
