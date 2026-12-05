// Generates resources/sample: the project "Create sample project" copies.
// Modules come straight from services/ (the same code the CLI demo uses); workflows are
// the examples re-pointed at module services (`mod:<name>`), MCP only.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const out = path.resolve(here, "..", "resources", "sample");

if (existsSync(out)) rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "modules"), { recursive: true });
mkdirSync(path.join(out, "workflows"), { recursive: true });

const copy = (from, to, files) => {
  for (const f of files) cpSync(path.join(repo, from, f), path.join(out, to, f), { recursive: true });
};
copy("services/python-analytics", "modules/python-analytics", ["analytics.py", "pyproject.toml"]);
copy("services/typescript-transforms", "modules/typescript-transforms", ["src", "tsconfig.json"]);
const pkg = JSON.parse(readFileSync(path.join(repo, "services/typescript-transforms/package.json"), "utf8"));
writeFileSync(
  path.join(out, "modules/typescript-transforms/package.json"),
  JSON.stringify({ name: pkg.name, version: pkg.version, private: true, description: pkg.description, main: pkg.main }, null, 2) + "\n"
);

const manifest = {
  name: "Sample",
  version: 1,
  modules: [
    { name: "python-analytics", dir: "modules/python-analytics", language: "python", entry: "analytics.py", className: "Analytics" },
    { name: "typescript-transforms", dir: "modules/typescript-transforms", language: "typescript", entry: "src/transformations.ts", className: "Transformations" }
  ]
};
writeFileSync(path.join(out, "polymuse.json"), JSON.stringify(manifest, null, 2) + "\n");

const SERVICE_MAP = {
  "svc-python": "mod:python-analytics",
  "svc-typescript": "mod:typescript-transforms",
  "svc-transforms-graft": "mod:typescript-transforms"
};
const now = new Date().toISOString();
for (const name of ["transaction-analysis", "statistics-pipeline"]) {
  const doc = JSON.parse(readFileSync(path.join(repo, "examples", `${name}.json`), "utf8"));
  doc.services = manifest.modules
    .filter((m) => doc.services.some((s) => SERVICE_MAP[s.id] === `mod:${m.name}`))
    .map((m) => ({
      id: `mod:${m.name}`,
      name: m.name,
      language: m.language,
      integration: "mcp",
      endpoint: "http://127.0.0.1:0/mcp",
      enabled: true,
      createdAt: now,
      updatedAt: now
    }));
  for (const n of doc.nodes) {
    const sep = n.functionId.indexOf("::");
    const svc = n.functionId.slice(0, sep);
    if (SERVICE_MAP[svc]) n.functionId = `${SERVICE_MAP[svc]}${n.functionId.slice(sep)}`;
  }
  writeFileSync(path.join(out, "workflows", `${name}.polymuse.json`), JSON.stringify(doc, null, 2) + "\n");
}
writeFileSync(
  path.join(out, "README.md"),
  `# Polymuse sample project

- \`modules/python-analytics\`: statistics in plain Python.
- \`modules/typescript-transforms\`: risk scoring and formatting in plain TypeScript.
- \`workflows/\`: graphs that wire them together.

Each module is hosted by its own Graftcode Gateway, started by Polymuse. Edit a file
and save: the Gateway restarts and its functions are re-discovered as nodes.
`
);
console.log(`sample project → ${out}`);
