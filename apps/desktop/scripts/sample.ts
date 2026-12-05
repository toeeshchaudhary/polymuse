// Generates resources/sample: the project "Create sample project" copies. Run with bun.
//
// It shows everything Polymuse does in one project:
// - modules in three languages (Python statistics, TypeScript transforms, a Python ML lab with
//   numpy / scikit-learn / plotly / matplotlib installed into the module's own .venv),
// - canvas workflows that render every kind of output (Plotly figures, a matplotlib image,
//   labelled charts, tables, JSON, text),
// - a REST back end made of workflows (HTTP route triggers, branching, Data blocks on SQLite),
// - calling the web (HTTP request), reusing workflows (Call workflow / For each), a schedule,
// - a full-stack React app (apps/studio) whose /api is those workflows.
//
// Workflows are built from the same node specs Muse writes, through the same builder and
// checker (src/main/muse/workflow-spec.ts), so a broken connection fails the build.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FunctionDefinition, FunctionParameter, ValueType, WorkflowDocument } from "@polymuse/core";
import { parseWorkflowDocument } from "@polymuse/core";
import { nativeFunctions } from "@polymuse/integrations";
import { appTemplate } from "../src/main/muse/app-template";
import { buildEdge, buildNode, check, layout, type Catalog, type Connection, type NodeSpec } from "../src/main/muse/workflow-spec";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const out = path.resolve(here, "..", "resources", "sample");
const now = "2026-01-01T00:00:00.000Z";

if (existsSync(out)) rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "workflows"), { recursive: true });
const write = (rel: string, content: string) => {
  const abs = path.join(out, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
};

// ---------------------------------------------------------------- modules
const copy = (from: string, to: string, files: string[]) => {
  for (const f of files) cpSync(path.join(repo, from, f), path.join(out, to, f), { recursive: true });
};
copy("services/python-analytics", "modules/python-analytics", ["analytics.py", "pyproject.toml"]);
copy("services/typescript-transforms", "modules/typescript-transforms", ["src", "tsconfig.json"]);
copy("services/ml-lab", "modules/ml-lab", ["ml_lab.py", "pyproject.toml"]);
const pkg = JSON.parse(readFileSync(path.join(repo, "services/typescript-transforms/package.json"), "utf8"));
write(
  "modules/typescript-transforms/package.json",
  JSON.stringify({ name: pkg.name, version: pkg.version, private: true, description: pkg.description, main: pkg.main }, null, 2) + "\n"
);

const manifest = {
  name: "Sample",
  version: 1,
  modules: [
    { name: "python-analytics", dir: "modules/python-analytics", language: "python", entry: "analytics.py", className: "Analytics" },
    { name: "typescript-transforms", dir: "modules/typescript-transforms", language: "typescript", entry: "src/transformations.ts", className: "Transformations" },
    { name: "ml-lab", dir: "modules/ml-lab", language: "python", entry: "ml_lab.py", className: "MlLab" }
  ]
};
write("polymuse.json", JSON.stringify(manifest, null, 2) + "\n");

// ---------------------------------------------------------------- the original two examples
const SERVICE_MAP: Record<string, string> = {
  "svc-python": "mod:python-analytics",
  "svc-typescript": "mod:typescript-transforms",
  "svc-transforms-graft": "mod:typescript-transforms"
};
const service = (m: (typeof manifest.modules)[number]) => ({
  id: `mod:${m.name}`,
  name: m.name,
  language: m.language,
  integration: "mcp",
  endpoint: "http://127.0.0.1:0/mcp",
  enabled: true,
  createdAt: now,
  updatedAt: now
});
for (const name of ["transaction-analysis", "statistics-pipeline"]) {
  const doc = JSON.parse(readFileSync(path.join(repo, "examples", `${name}.json`), "utf8"));
  doc.services = manifest.modules.filter((m) => doc.services.some((s: { id: string }) => SERVICE_MAP[s.id] === `mod:${m.name}`)).map(service);
  for (const n of doc.nodes) {
    const sep = n.functionId.indexOf("::");
    const svc = n.functionId.slice(0, sep);
    if (SERVICE_MAP[svc]) n.functionId = `${SERVICE_MAP[svc]}${n.functionId.slice(sep)}`;
  }
  doc.createdAt = doc.updatedAt = now;
  write(`workflows/${name}.polymuse.json`, JSON.stringify(doc, null, 2) + "\n");
}

// ---------------------------------------------------------------- database and secrets
write(
  "db/schema.sql",
  `-- The project's database (SQLite). Polymuse applies this file whenever it changes;
-- the workflows' Data blocks and apps/studio both use it.

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT 'general',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ml_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset TEXT NOT NULL,
  hidden INTEGER NOT NULL,
  epochs INTEGER NOT NULL,
  learning_rate REAL NOT NULL,
  accuracy REAL NOT NULL,
  auc REAL,
  final_loss REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS weather_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  temperature REAL,
  wind REAL,
  observed_at TEXT NOT NULL,
  UNIQUE (city, observed_at)
);
`
);
write(
  ".env.example",
  `# Secrets for Secret blocks. Copy this file to .env (never committed) and fill it in.
# A Secret block named GREETING reads the value below; run logs show it as ••••.
GREETING=Hello from a secret
`
);
write(".gitignore", ".env\nnode_modules/\n");

// ---------------------------------------------------------------- the catalog
const s = (name: string, description?: string): FunctionParameter => ({ name, type: { type: "string" }, required: true, ...(description ? { description } : {}) });
const i = (name: string): FunctionParameter => ({ name, type: { type: "integer" }, required: true });
const f = (name: string): FunctionParameter => ({ name, type: { type: "number" }, required: true });
const mod = (module: string, name: string, parameters: FunctionParameter[], output: ValueType = { type: "string" }): FunctionDefinition => ({
  id: `mod:${module}::${name}`,
  serviceId: `mod:${module}`,
  remoteName: name,
  displayName: name,
  language: "python",
  invocation: "mcp",
  parameters,
  output,
  role: "function"
});
const ML: FunctionDefinition[] = [
  mod("ml-lab", "make_dataset", [s("kind"), i("samples"), f("noise"), i("seed")]),
  mod("ml-lab", "dataset_plot", [s("dataset")]),
  mod("ml-lab", "train", [s("dataset"), i("hidden"), i("epochs"), f("learning_rate"), i("seed")]),
  mod("ml-lab", "metrics", [s("training")]),
  mod("ml-lab", "metric_rows", [s("training")]),
  mod("ml-lab", "history_rows", [s("training")]),
  mod("ml-lab", "training_curves", [s("training")]),
  mod("ml-lab", "confusion_heatmap", [s("training")]),
  mod("ml-lab", "roc_plot", [s("training")]),
  mod("ml-lab", "decision_boundary", [s("dataset"), s("training")]),
  mod("ml-lab", "predict", [s("training"), f("x"), f("y")]),
  mod("ml-lab", "compare_models", [s("dataset"), i("seed")]),
  mod("ml-lab", "summary", [s("training")]),
  mod("ml-lab", "report", [s("dataset"), s("training")])
];
const catalog: Catalog = new Map([...nativeFunctions, ...ML].map((d) => [d.id, d]));

function workflow(name: string, description: string, specs: NodeSpec[], connections: Connection[], extra: Partial<WorkflowDocument> = {}) {
  const problems: string[] = [];
  const nodes = specs.map((sp) => buildNode(sp, catalog, problems)).filter((n): n is NonNullable<typeof n> => !!n);
  const edges = connections.map((c, k) => buildEdge(c, nodes, catalog, problems, k + 1)).filter((e): e is NonNullable<typeof e> => !!e);
  layout(nodes, edges, new Set(), catalog);
  const mods = [...new Set(nodes.map((n) => /^mod:([^:]+)::/.exec(n.functionId)?.[1]).filter((m): m is string => !!m))];
  const doc: WorkflowDocument = {
    schemaVersion: 1,
    id: `wf_${name.replace(/-/g, "_")}`,
    name,
    description,
    services: manifest.modules.filter((m) => mods.includes(m.name)).map(service) as WorkflowDocument["services"],
    nodes,
    edges,
    viewport: { x: 40, y: 40, zoom: 0.75 },
    createdAt: now,
    updatedAt: now,
    ...extra
  };
  const { errors } = check(doc, catalog);
  problems.push(...errors);
  const parsed = parseWorkflowDocument(doc);
  if (!parsed.ok) problems.push(...parsed.issues);
  if (problems.length) throw new Error(`workflow ${name}:\n- ${problems.join("\n- ")}`);
  write(`workflows/${name}.polymuse.json`, JSON.stringify(doc, null, 2) + "\n");
}

// ---------------------------------------------------------------- ML: every kind of output
workflow(
  "ml-training",
  "Generates a 2-class dataset, trains a small numpy neural network on it and shows the data, training curves, confusion matrix, ROC curve, decision boundary, a model comparison and the scores. Each run is saved to ml_runs.",
  [
    { id: "dataset", kind: "input", type: "text", value: "moons", label: "Dataset (moons, circles, blobs, spiral)" },
    { id: "samples", kind: "input", type: "number", value: 400, label: "Samples" },
    { id: "noise", kind: "input", type: "number", value: 0.2, label: "Noise" },
    { id: "hidden", kind: "input", type: "number", value: 16, label: "Hidden units" },
    { id: "epochs", kind: "input", type: "number", value: 600, label: "Epochs" },
    { id: "learning_rate", kind: "input", type: "number", value: 0.5, label: "Learning rate" },
    { id: "seed", kind: "input", type: "number", value: 1, label: "Random seed" },
    { id: "data", kind: "function", function: "ml-lab.make_dataset", label: "Make dataset" },
    { id: "model", kind: "function", function: "ml-lab.train", label: "Train network" },
    { id: "scatter", kind: "function", function: "ml-lab.dataset_plot", label: "Scatter (Plotly)" },
    { id: "curves", kind: "function", function: "ml-lab.training_curves", label: "Curves (Plotly)" },
    { id: "confusion", kind: "function", function: "ml-lab.confusion_heatmap", label: "Heatmap (Plotly)" },
    { id: "roc", kind: "function", function: "ml-lab.roc_plot", label: "ROC (Plotly)" },
    { id: "boundary", kind: "function", function: "ml-lab.decision_boundary", label: "Boundary (matplotlib)" },
    { id: "compare", kind: "function", function: "ml-lab.compare_models", label: "Compare models" },
    { id: "scores", kind: "function", function: "ml-lab.metric_rows", label: "Score rows" },
    { id: "history", kind: "function", function: "ml-lab.history_rows", label: "History rows" },
    { id: "summary", kind: "function", function: "ml-lab.summary", label: "Run summary" },
    { id: "save", kind: "block", block: "db_insert", inputs: { table: "ml_runs" }, label: "Save run" },
    { id: "show_data", kind: "output", type: "visual", label: "Data" },
    { id: "show_curves", kind: "output", type: "visual", label: "Training curves" },
    { id: "show_confusion", kind: "output", type: "visual", label: "Confusion matrix" },
    { id: "show_roc", kind: "output", type: "visual", label: "ROC curve" },
    { id: "show_boundary", kind: "output", type: "visual", label: "Decision boundary" },
    { id: "show_compare", kind: "output", type: "visual", label: "Model comparison (bar chart)" },
    { id: "show_scores", kind: "output", type: "table", label: "Scores" },
    { id: "show_history", kind: "output", type: "visual", label: "Training history (line chart)" },
    { id: "show_saved", kind: "output", type: "json", label: "Saved run" }
  ],
  [
    { from: "dataset", to: "data.kind" },
    { from: "samples", to: "data.samples" },
    { from: "noise", to: "data.noise" },
    { from: "seed", to: "data.seed" },
    { from: "data", to: "model.dataset" },
    { from: "hidden", to: "model.hidden" },
    { from: "epochs", to: "model.epochs" },
    { from: "learning_rate", to: "model.learning_rate" },
    { from: "seed", to: "model.seed" },
    { from: "data", to: "scatter.dataset" },
    { from: "model", to: "curves.training" },
    { from: "model", to: "confusion.training" },
    { from: "model", to: "roc.training" },
    { from: "data", to: "boundary.dataset" },
    { from: "model", to: "boundary.training" },
    { from: "data", to: "compare.dataset" },
    { from: "seed", to: "compare.seed" },
    { from: "model", to: "scores.training" },
    { from: "model", to: "history.training" },
    { from: "model", to: "summary.training" },
    { from: "summary", to: "save.row" },
    { from: "scatter", to: "show_data" },
    { from: "curves", to: "show_curves" },
    { from: "confusion", to: "show_confusion" },
    { from: "roc", to: "show_roc" },
    { from: "boundary", to: "show_boundary" },
    { from: "compare", to: "show_compare" },
    { from: "scores", to: "show_scores" },
    { from: "history", to: "show_history" },
    { from: "save", to: "show_saved" }
  ],
  {
    app: {
      title: "Train a neural network",
      description: "Pick a dataset and the network's size, then train it and see how it learned.",
      inputs: ["dataset", "samples", "noise", "hidden", "epochs", "learning_rate"],
      outputs: ["show_boundary", "show_curves", "show_confusion", "show_roc", "show_compare", "show_scores"]
    }
  }
);

// ---------------------------------------------------------------- REST back end for apps/studio
workflow(
  "notes-list",
  "GET /api/notes: every note, newest first.",
  [
    { id: "req", kind: "trigger", type: "http", method: "GET", path: "/api/notes" },
    { id: "find", kind: "block", block: "db_find", inputs: { table: "notes", order: "id desc", limit: 200 }, label: "All notes" },
    { id: "reply", kind: "output", type: "response" }
  ],
  [{ from: "find", to: "reply.body" }]
);

workflow(
  "notes-create",
  "POST /api/notes: checks the title, stores the note and returns it (201), or explains what's missing (400).",
  [
    { id: "req", kind: "trigger", type: "http", method: "POST", path: "/api/notes", sample: { title: "First note", body: "Made on the canvas", tag: "demo" } },
    { id: "title", kind: "block", block: "extract_property", inputs: { path: "body.title", fallback: "" }, label: "Title" },
    { id: "missing", kind: "block", block: "compare", inputs: { op: "is empty" }, label: "Title missing?" },
    { id: "reject", kind: "block", block: "if", inputs: { value: { error: "A note needs a title." } }, label: "If missing" },
    { id: "accept", kind: "block", block: "if_not", label: "Otherwise" },
    { id: "save", kind: "block", block: "db_insert", inputs: { table: "notes" }, label: "Insert note" },
    { id: "bad", kind: "output", type: "response", inputs: { status: 400 }, label: "400 Bad request" },
    { id: "created", kind: "output", type: "response", inputs: { status: 201 }, label: "201 Created" }
  ],
  [
    { from: "req", to: "title.value" },
    { from: "title", to: "missing.a" },
    { from: "missing", to: "reject.condition" },
    { from: "missing", to: "accept.condition" },
    { from: "req.body", to: "accept.value" },
    { from: "accept", to: "save.row" },
    { from: "reject", to: "bad.body" },
    { from: "save", to: "created.body" }
  ]
);

workflow(
  "notes-delete",
  "DELETE /api/notes/:id: removes one note.",
  [
    { id: "req", kind: "trigger", type: "http", method: "DELETE", path: "/api/notes/:id" },
    { id: "remove", kind: "block", block: "db_delete", inputs: { table: "notes" }, label: "Delete note" },
    { id: "reply", kind: "output", type: "response" }
  ],
  [
    { from: "req.params", to: "remove.where" },
    { from: "remove", to: "reply.body" }
  ]
);

workflow(
  "ml-runs",
  "GET /api/ml/runs: the latest saved training runs.",
  [
    { id: "req", kind: "trigger", type: "http", method: "GET", path: "/api/ml/runs" },
    {
      id: "query",
      kind: "block",
      block: "db_query",
      inputs: { sql: "SELECT id, dataset, hidden, epochs, learning_rate, accuracy, auc, created_at FROM ml_runs ORDER BY id DESC LIMIT 25" },
      label: "Latest runs"
    },
    { id: "reply", kind: "output", type: "response" }
  ],
  [{ from: "query", to: "reply.body" }]
);

workflow(
  "ml-train",
  "POST /api/ml/train {dataset, samples, hidden, epochs, learning_rate}: trains the network, saves the run and returns its scores, history and decision-boundary image.",
  [
    { id: "req", kind: "trigger", type: "http", method: "POST", path: "/api/ml/train", sample: { dataset: "moons", samples: 400, hidden: 16, epochs: 600, learning_rate: 0.5 } },
    { id: "data", kind: "function", function: "ml-lab.make_dataset", inputs: { noise: 0.2, seed: 1 }, label: "Make dataset" },
    { id: "model", kind: "function", function: "ml-lab.train", inputs: { seed: 1 }, label: "Train network" },
    { id: "summary", kind: "function", function: "ml-lab.summary", label: "Run summary" },
    { id: "save", kind: "block", block: "db_insert", inputs: { table: "ml_runs" }, label: "Save run" },
    { id: "report", kind: "function", function: "ml-lab.report", label: "Report" },
    { id: "body", kind: "block", block: "merge", label: "Report + saved id" },
    { id: "reply", kind: "output", type: "response" }
  ],
  [
    { from: "req.body.dataset", to: "data.kind" },
    { from: "req.body.samples", to: "data.samples" },
    { from: "data", to: "model.dataset" },
    { from: "req.body.hidden", to: "model.hidden" },
    { from: "req.body.epochs", to: "model.epochs" },
    { from: "req.body.learning_rate", to: "model.learning_rate" },
    { from: "model", to: "summary.training" },
    { from: "summary", to: "save.row" },
    { from: "data", to: "report.dataset" },
    { from: "model", to: "report.training" },
    { from: "report", to: "body.a" },
    { from: "save", to: "body.b" },
    { from: "body", to: "reply.body" }
  ]
);

// ---------------------------------------------------------------- the web, reuse, schedules, secrets
const CITIES = [
  { city: "London", latitude: 51.5072, longitude: -0.1276 },
  { city: "Tokyo", latitude: 35.6762, longitude: 139.6503 },
  { city: "New York", latitude: 40.7128, longitude: -74.006 },
  { city: "Sydney", latitude: -33.8688, longitude: 151.2093 }
];

workflow(
  "weather-now",
  "Current weather for one place from the free Open-Meteo API (no key). Other workflows reuse it.",
  [
    { id: "place", kind: "input", type: "json", value: CITIES[0], label: "Place" },
    {
      id: "url",
      kind: "block",
      block: "template",
      inputs: { template: "https://api.open-meteo.com/v1/forecast?latitude={{latitude}}&longitude={{longitude}}&current=temperature_2m,wind_speed_10m" },
      label: "Build URL"
    },
    { id: "fetch", kind: "block", block: "http_request", label: "Open-Meteo" },
    { id: "reading", kind: "block", block: "merge", label: "Place + reading" },
    { id: "show", kind: "output", type: "json", key: "reading", label: "Reading" }
  ],
  [
    { from: "place", to: "url.values" },
    { from: "url", to: "fetch.url" },
    { from: "place", to: "reading.a" },
    { from: "fetch.body.current", to: "reading.b" },
    { from: "reading", to: "show" }
  ]
);

workflow(
  "weather-cities",
  "Runs weather-now once per city (For each) and charts the temperatures.",
  [
    { id: "cities", kind: "input", type: "json", value: CITIES, label: "Cities" },
    { id: "each", kind: "block", block: "for_each", inputs: { workflow: "weather-now", as: "place" }, label: "For each city" },
    { id: "chart", kind: "output", type: "visual", label: "Temperatures" }
  ],
  [
    { from: "cities", to: "each.items" },
    { from: "each", to: "chart" }
  ]
);

workflow(
  "weather-log",
  "Every 30 minutes (switch it on in the trigger), records each city's weather in weather_readings. A reading already stored is skipped, so it is safe to run again.",
  [
    { id: "every", kind: "trigger", type: "schedule", every: "30m", enabled: false, label: "Every 30 min" },
    { id: "fetch", kind: "block", block: "call_workflow", inputs: { workflow: "weather-cities" }, label: "Fetch all cities" },
    {
      id: "store",
      kind: "block",
      block: "db_execute",
      inputs: {
        sql: "INSERT OR IGNORE INTO weather_readings (city, temperature, wind, observed_at)\nSELECT json_extract(value, '$.city'), json_extract(value, '$.temperature_2m'), json_extract(value, '$.wind_speed_10m'), json_extract(value, '$.time')\nFROM json_each(?)"
      },
      label: "Store readings"
    },
    { id: "json", kind: "block", block: "to_string", label: "As JSON text" },
    { id: "stored", kind: "output", type: "json", label: "Stored" }
  ],
  [
    { from: "fetch", to: "json.value" },
    { from: "json", to: "store.params" },
    { from: "store", to: "stored" }
  ]
);

workflow(
  "weather-history",
  "GET /api/weather: stored readings per city (latest, min, max, average).",
  [
    { id: "req", kind: "trigger", type: "http", method: "GET", path: "/api/weather" },
    {
      id: "query",
      kind: "block",
      block: "db_query",
      inputs: {
        sql: "SELECT city, (SELECT temperature FROM weather_readings w2 WHERE w2.city = w.city ORDER BY observed_at DESC LIMIT 1) AS latest, MIN(temperature) AS min, MAX(temperature) AS max, ROUND(AVG(temperature), 1) AS average, COUNT(*) AS readings FROM weather_readings w GROUP BY city ORDER BY city"
      },
      label: "Per-city summary"
    },
    { id: "reply", kind: "output", type: "response" }
  ],
  [{ from: "query", to: "reply.body" }]
);

workflow(
  "secret-greeting",
  "Reads GREETING from .env with a Secret block (copy .env.example to .env). Run logs mask the value.",
  [
    { id: "name", kind: "input", type: "text", value: "Ada", label: "Name" },
    { id: "greeting", kind: "block", block: "secret", inputs: { name: "GREETING" }, label: "GREETING" },
    { id: "text", kind: "block", block: "template", inputs: { template: "{{0}}, {{1}}!" }, label: "Message" },
    { id: "pair", kind: "block", block: "merge", label: "[greeting, name]" },
    { id: "show", kind: "output", type: "text", label: "Message" }
  ],
  [
    { from: "greeting", to: "pair.a" },
    { from: "name", to: "pair.b" },
    { from: "pair", to: "text.values" },
    { from: "text", to: "show" }
  ]
);

// ---------------------------------------------------------------- the app
// The starter every app gets, with the page and server files from scripts/sample-app on top.
for (const [rel, content] of Object.entries(appTemplate("studio", "Polymuse Studio"))) write(`apps/studio/${rel}`, content);
cpSync(path.join(here, "sample-app"), path.join(out, "apps", "studio"), { recursive: true });

write(
  "README.md",
  readFileSync(path.join(here, "sample-readme.md"), "utf8")
);

console.log(`sample written to ${path.relative(repo, out)}`);
