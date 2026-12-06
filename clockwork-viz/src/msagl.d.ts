// @msagl/core's ESM entry is broken (extensionless imports), so we import the
// bundled IIFE, which has no type declarations. See test/router-comparison.test.ts.
declare module "@msagl/core/dist.min.js";
