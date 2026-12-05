// Bundles the deploy server into one ESM file; `esbuild` stays external because it is the
// TypeScript compiler used for modules at runtime and locates its own binary.
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dev = process.argv.includes("--dev");

await build({
  entryPoints: [path.join(root, "src/index.ts")],
  outfile: path.join(root, "dist/index.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: dev ? "inline" : false,
  logLevel: "info",
  external: ["esbuild"],
  banner: {
    js: "import { createRequire as __polymuseCreateRequire } from 'node:module'; const require = __polymuseCreateRequire(import.meta.url);"
  }
});
