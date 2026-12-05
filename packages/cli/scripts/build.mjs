import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [path.join(root, "src/cli.ts")],
  outfile: path.join(root, "dist/cli.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // esbuild finds its native binary relative to its own files: load it from node_modules.
  external: ["esbuild"],
  logLevel: "info",
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __pmRequire } from 'node:module'; const require = __pmRequire(import.meta.url);"
  }
});
