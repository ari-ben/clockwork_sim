import { defineConfig } from "vitest/config";
export default defineConfig({
    test: {
        environment: "jsdom",           // renderer tests need a DOM
        include: ["test/**/*.test.ts"], // per-file override via `// @vitest-environment node`
    },
});
