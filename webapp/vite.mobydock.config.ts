import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The page inside the `mobydock` program: three files with fixed names, which Rust reads in when it is compiled
// (src/web.rs). They are committed, so building the program needs no Node. No service worker: the page is only
// worth something while the program behind it answers.
export default defineConfig({
  root: path.resolve(import.meta.dirname, "src/mobydock"),
  base: "./",
  css: { postcss: import.meta.dirname },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  plugins: [react()],
  build: {
    outDir: path.resolve(import.meta.dirname, "page"),
    emptyOutDir: true,
    modulePreload: false,
    cssCodeSplit: false,
    license: { fileName: "licenses.md" },
    rolldownOptions: {
      output: {
        codeSplitting: false,
        entryFileNames: "app.js",
        assetFileNames: "app[extname]",
      },
    },
  },
  server: { proxy: { "/status.json": "http://127.0.0.1:7410" } },
});
