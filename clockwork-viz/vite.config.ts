import { defineConfig } from "vite";
import anywidget from "@anywidget/vite";

// Two modes:
//   `vite`             → dev server, serves index.html + src/standalone.ts (HMR)
//   `vite build`       → library build of the AnyWidget bundle (dist/index.js)
//
// The lib build only kicks in for `build`; the dev server uses the root
// index.html as its entry, so the standalone harness "just works".
export default defineConfig(({ command }) => ({
    build:
        command === "build"
            ? {
                  lib: {
                      entry: "src/index.ts",
                      formats: ["es"],
                      fileName: "index",
                  },
                  outDir: "dist",
                  rollupOptions: {
                      output: { assetFileNames: "[name][extname]" },
                  },
              }
            : {},
    plugins: [anywidget()],
}));
