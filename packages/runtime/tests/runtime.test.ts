import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { WorkflowDocument, WorkflowNode } from "@polymuse/core";
import { ProjectRuntime, contractChanges, matchPath, parseDotEnv, pythonDependencies, renderClient, splitSql, type ProjectLike } from "../src";

const N = (n: string) => `polymuse.native::${n}`;
const roots: string[] = [];
const runtimes: ProjectRuntime[] = [];
afterEach(() => {
  runtimes.splice(0).forEach((r) => r.close());
  roots.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});

function node(id: string, block: string, parameters: Record<string, unknown> = {}, extra: Partial<WorkflowNode> = {}): WorkflowNode {
  return { id, functionId: N(block), position: { x: 0, y: Number(id.length) }, parameters: parameters as never, config: {}, ...extra };
}
const edge = (from: string, to: string, param: string) => ({ id: `${from}-${to}-${param}`, sourceNodeId: from, sourceOutput: "result", targetNodeId: to, targetParameter: param });

function workflow(name: string, nodes: WorkflowNode[], edges: ReturnType<typeof edge>[]): WorkflowDocument {
  return { schemaVersion: 1, id: `wf_${name}`, name, services: [], nodes, edges, viewport: { x: 0, y: 0, zoom: 1 }, createdAt: "", updatedAt: "" };
}

function project(files: Record<string, string | WorkflowDocument>): { rt: ProjectRuntime; root: string } {
  const root = mkdtempSync(path.join(tmpdir(), "pm-rt-"));
  roots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), typeof content === "string" ? content : JSON.stringify(content));
  }
  const p = { root, resolve: (rel: string) => path.join(root, rel) } as unknown as ProjectLike;
  const rt = new ProjectRuntime({ project: p, gateways: () => null, schedules: false });
  runtimes.push(rt);
  return { rt, root };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, -- what to do; a ; inside a comment is fine
  done INTEGER NOT NULL DEFAULT 0
);
`;

// POST /api/todos: insert the body as a row; reject a missing title with 400 via If / If not.
const createTodo = workflow(
  "create-todo",
  [
    node("req", "http_trigger", { method: "POST", path: "/api/todos", sample: { title: "Milk" } }),
    node("body", "extract_property", { path: "body" }),
    node("title", "extract_property", { path: "body.title", fallback: null }),
    node("has", "compare", { op: "exists" }),
    node("ok", "if"),
    node("bad", "if_not", { value: { error: "title is required" } }),
    node("save", "db_insert", { table: "todos" }),
    node("created", "http_response", { status: 201 }),
    node("rejected", "http_response", { status: 400 })
  ],
  [
    edge("req", "body", "value"),
    edge("req", "title", "value"),
    edge("title", "has", "a"),
    edge("has", "ok", "condition"),
    edge("body", "ok", "value"),
    edge("has", "bad", "condition"),
    edge("ok", "save", "row"),
    edge("save", "created", "body"),
    edge("bad", "rejected", "body")
  ]
);

// GET /api/todos/:id → the row.
const getTodo = workflow(
  "get-todo",
  [
    node("req", "http_trigger", { method: "GET", path: "/api/todos/:id" }),
    node("id", "extract_property", { path: "params.id" }),
    node("num", "to_number"),
    node("rows", "db_query", { sql: "SELECT * FROM todos WHERE id = ?" }),
    node("out", "json_output", {}, { key: "todo" })
  ],
  [edge("req", "id", "value"), edge("id", "num", "value"), edge("num", "rows", "params"), edge("rows", "out", "value")]
);

describe("project runtime", () => {
  it("serves routes from workflows: database writes, branches and responses", async () => {
    const { rt } = project({ "db/schema.sql": SCHEMA, "workflows/create-todo.polymuse.json": createTodo, "workflows/get-todo.polymuse.json": getTodo });
    rt.start();

    const made = await rt.runner.handleRoute({ method: "POST", path: "/api/todos/", body: { title: "Buy milk" } });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ id: 1, title: "Buy milk", done: 0 });

    const rejected = await rt.runner.handleRoute({ method: "POST", path: "/api/todos", body: {} });
    expect(rejected).toEqual({ status: 400, headers: {}, body: { error: "title is required" } });
    const rec = rt.runner.recentRuns("create-todo")[0];
    expect(rec.status).toBe("success"); // a branch not taken is not a failure
    expect(rec.results.find((r) => r.nodeId === "save")?.status).toBe("skipped");

    const got = await rt.runner.handleRoute({ method: "GET", path: "/api/todos/1" });
    expect(got.status).toBe(200);
    expect(got.body).toEqual({ todo: [{ id: 1, title: "Buy milk", done: 0 }] });

    expect((await rt.runner.handleRoute({ method: "DELETE", path: "/api/todos/1" })).status).toBe(405);
    expect((await rt.runner.handleRoute({ method: "GET", path: "/api/nope" })).status).toBe(404);
  });

  it("runs a scheduled job when it is run by hand, but leaves HTTP routes alone", async () => {
    const job = workflow(
      "nightly",
      [
        node("tick", "schedule_trigger", { every: "1d", enabled: false }),
        node("title", "template", { template: "ran at {{firedAt}}" }),
        node("row", "json_input", { value: { title: "from the job", done: 0 } }),
        node("save", "db_insert", { table: "todos" }),
        node("route", "http_trigger", { path: "/api/nightly" }),
        node("reply", "http_response")
      ],
      [edge("tick", "title", "values"), edge("row", "save", "row"), edge("route", "reply", "body")]
    );
    const { rt } = project({ "db/schema.sql": SCHEMA, "workflows/nightly.polymuse.json": job });
    rt.start();
    await rt.runner.run("nightly", {}, { source: "api" });
    const rec = rt.runner.recentRuns("nightly")[0];
    const status = (id: string) => rec.results.find((x) => x.nodeId === id)?.status;
    expect(status("tick")).toBe("success");
    expect(status("title")).toBe("success");
    expect(status("save")).toBe("success");
    expect(status("reply")).toBe("skipped");
    expect(rec.status).toBe("success");
  });

  it("calls workflows from workflows, once per item with For each", async () => {
    const double = workflow(
      "double",
      [node("n", "number_input", { value: 1 }, { key: "n" }), node("twice", "merge"), node("out", "json_output", {}, { key: "result" })],
      [edge("n", "twice", "a"), edge("n", "twice", "b"), edge("twice", "out", "value")]
    );
    const each = workflow(
      "each",
      [node("items", "json_input", { value: [1, 2] }), node("map", "for_each", { workflow: "double", as: "n" }), node("out", "json_output", {}, { key: "all" })],
      [edge("items", "map", "items"), edge("map", "out", "value")]
    );
    const { rt } = project({ "workflows/double.polymuse.json": double, "workflows/each.polymuse.json": each });
    const r = await rt.runner.run("each", {}, { source: "cli" });
    expect(r.errors).toEqual([]);
    expect(r.outputs.all).toEqual([[1, 1], [2, 2]]);
    // Nested calls don't flood the run history.
    expect(rt.runner.recentRuns().map((x) => x.workflow)).toEqual(["each"]);
  });

  it("joins branches: If / If not → First of, and a skipped branch isn't a failure", async () => {
    const pick = workflow(
      "size",
      [
        node("n", "number_input", { value: 5 }, { key: "n" }),
        node("big", "compare", { op: ">", b: 3 }),
        node("yes", "if", { value: "big" }),
        node("no", "if_not", { value: "small" }),
        node("join", "first_of"),
        node("out", "text_output", {}, { key: "size" })
      ],
      [edge("n", "big", "a"), edge("big", "yes", "condition"), edge("big", "no", "condition"), edge("yes", "join", "a"), edge("no", "join", "b"), edge("join", "out", "value")]
    );
    const { rt } = project({ "workflows/size.polymuse.json": pick });
    const big = await rt.runner.run("size", { n: 9 }, { source: "cli" });
    expect([big.status, big.outputs.size]).toEqual(["success", "big"]);
    const small = await rt.runner.run("size", { n: "1" }, { source: "cli" });
    expect([small.status, small.outputs.size]).toEqual(["success", "small"]);
    expect(small.record.results.find((r) => r.nodeId === "yes")?.status).toBe("skipped");
  });

  it("keeps secrets out of run records", async () => {
    const wf = workflow(
      "uses-secret",
      [node("key", "secret", { name: "API_KEY" }), node("hdr", "template", { template: "Bearer {{k}}" }), node("obj", "merge", { b: {} }), node("out", "text_output")],
      [edge("key", "obj", "a"), edge("hdr", "out", "value")]
    );
    wf.nodes.find((n) => n.id === "obj")!.parameters = { a: { k: "" }, b: {} } as never;
    const { rt } = project({ ".env": 'API_KEY="sk-very-secret-123"\n', "workflows/uses-secret.polymuse.json": wf });
    const r = await rt.runner.run("uses-secret", {}, { source: "cli" });
    expect(JSON.stringify(r.record)).not.toContain("sk-very-secret-123");
    expect(r.record.results.find((x) => x.nodeId === "key")?.output).toBe("••••••");
  });

  it("uses stable input names and reports changes that break an app", () => {
    const v1 = workflow("quote", [node("amt", "number_input", { value: 2 }, { key: "amount" }), node("o", "json_output", {}, { key: "total" })], [edge("amt", "o", "value")]);
    const { rt, root } = project({
      "workflows/quote.polymuse.json": v1,
      "apps/shop/package.json": "{}",
      "apps/shop/server/workflows.ts": "export async function runWorkflow() {}",
      "apps/shop/server/api.ts": 'await workflows.quote({ amount: 3 });'
    });
    rt.start();
    const gen = readFileSync(path.join(root, "apps/shop/server/polymuse.gen.ts"), "utf8");
    expect(gen).toContain('"quote": { amount?: number };');
    expect(gen).toContain("quote: (inputs");

    // Recreate the input block on the canvas with a new id but the same key: nothing breaks.
    const v2 = workflow("quote", [node("n2", "number_input", { value: 2 }, { key: "amount" }), node("o", "json_output", {}, { key: "total" })], [edge("n2", "o", "value")]);
    writeFileSync(path.join(root, "workflows/quote.polymuse.json"), JSON.stringify(v2));
    expect(rt.filesChanged(["workflows/quote.polymuse.json"]).warnings).toEqual([]);

    // Rename the key: the app's call breaks, and Polymuse says so.
    const v3 = workflow("quote", [node("n2", "number_input", { value: 2 }, { key: "qty" }), node("o", "json_output", {}, { key: "total" })], [edge("n2", "o", "value")]);
    writeFileSync(path.join(root, "workflows/quote.polymuse.json"), JSON.stringify(v3));
    const report = rt.filesChanged(["workflows/quote.polymuse.json"]);
    expect(report.warnings).toEqual(['apps/shop uses quote, but input "amount" is gone.']);
    expect(readFileSync(path.join(root, "apps/shop/server/polymuse.gen.ts"), "utf8")).toContain("qty?: number");
  });
});

describe("helpers", () => {
  it("matches route patterns", () => {
    expect(matchPath("/api/orders/:id", "/api/orders/42")).toEqual({ id: "42" });
    expect(matchPath("/api/orders/:id", "/api/orders")).toBeNull();
    expect(matchPath("/api/files/*", "/api/files/a/b")).toEqual({ rest: "a/b" });
  });
  it("splits SQL outside quotes and comments", () => {
    expect(splitSql("CREATE TABLE a (x TEXT DEFAULT ';'); -- c;\nINSERT INTO a VALUES ('1;2');")).toEqual(["CREATE TABLE a (x TEXT DEFAULT ';')", "INSERT INTO a VALUES ('1;2')"]);
  });
  it("reads .env files", () => {
    expect(parseDotEnv('A=1\n# x\nexport B="two words"\nC=3 # note\n')).toEqual({ A: "1", B: "two words", C: "3" });
  });
  it("renders a client and diffs contracts", () => {
    const c = { name: "price-quote", description: "Prices a basket", endpoint: "", inputs: [{ id: "items", node: "i", label: "Items", type: "list", default: [] }], outputs: [], routes: [{ method: "GET", path: "/api/q", node: "r" }], schedules: [], trivial: false };
    expect(renderClient([c], "import { runWorkflow } from './x';")).toContain('"GET /api/q": "price-quote"');
    expect(contractChanges([c], [])).toEqual([{ workflow: "price-quote", problems: ["the workflow price-quote was deleted or renamed"], removedRoutes: ["GET /api/q"] }]);
  });
});

describe("python packages", () => {
  it("reads dependencies from pyproject.toml's [project] table and notices requirements.txt", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pm-py-"));
    try {
      writeFileSync(
        path.join(dir, "pyproject.toml"),
        '[build-system]\nrequires = ["setuptools"]\n\n[project]\nname = "x"\ndependencies = [\n  "numpy>=2",\n  \'scikit-learn\',\n  "plotly",\n]\n'
      );
      expect(pythonDependencies(dir)).toEqual({ list: ["numpy>=2", "scikit-learn", "plotly"], requirements: null });
      writeFileSync(path.join(dir, "requirements.txt"), "pandas\n");
      writeFileSync(path.join(dir, "pyproject.toml"), '[project]\nname = "x"\ndependencies = []\n');
      expect(pythonDependencies(dir)).toEqual({ list: [], requirements: path.join(dir, "requirements.txt") });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
