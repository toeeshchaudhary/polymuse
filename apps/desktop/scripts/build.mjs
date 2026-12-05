// Bundles the Electron main process and preload with esbuild.
//   node scripts/build.mjs          production bundle
//   node scripts/build.mjs --dev    with inline sourcemaps
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dev = process.argv.includes("--dev");

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: dev ? "inline" : false,
  logLevel: "info",
  // Native / self-locating packages stay external and ship in node_modules.
  external: ["electron", "node-pty", "esbuild"]
};

await build({
  ...common,
  entryPoints: [path.join(root, "src/main/index.ts")],
  outfile: path.join(root, "dist/main/index.cjs"),
  // import.meta.url in ESM workspace sources (execution host) → CommonJS equivalent.
  define: { "import.meta.url": "__polymuse_import_meta_url" },
  banner: { js: "const __polymuse_import_meta_url = require('url').pathToFileURL(__filename).href;" }
});

await build({
  ...common,
  entryPoints: [path.join(root, "src/preload/index.ts")],
  outfile: path.join(root, "dist/preload/index.cjs")
});
