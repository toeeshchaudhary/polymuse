import { describe, expect, it } from "vitest";
import type { FunctionDefinition, WorkflowDocument } from "@polymuse/core";
import { nativeFunctions } from "@polymuse/integrations";
import { applyChanges, buildEdge, buildNode, check, edgeToConnection, nodeToSpec, type Catalog, type NodeSpec } from "../src/main/muse/workflow-spec";

const total: FunctionDefinition = {
  id: "mod:pricing::total",
  serviceId: "mod:pricing",
  remoteName: "total",
  displayName: "Total",
  language: "python",
  invocation: "mcp",
  parameters: [
    { name: "items", type: { type: "string" }, required: true },
    { name: "tax", type: { type: "number" }, required: false, defaultValue: 0 }
  ],
  output: { type: "number" },
  role: "function"
};
const catalog: Catalog = new Map([...nativeFunctions, total].map((d) => [d.id, d]));

function doc(specs: NodeSpec[], conns: { from: string; to: string }[]): WorkflowDocument {
  const problems: string[] = [];
  const nodes = specs.map((s) => buildNode(s, catalog, problems)!);
  const edges = conns.map((c, i) => buildEdge(c, nodes, catalog, problems, i + 1)!);
  expect(problems).toEqual([]);
  nodes.forEach((n, i) => (n.position = { x: i * 340, y: 0 }));
  return { schemaVersion: 1, id: "wf", name: "quote", services: [], nodes, edges, viewport: { x: 0, y: 0, zoom: 1 }, createdAt: "", updatedAt: "" };
}

const base = () =>
  doc(
    [
      { id: "req", kind: "trigger", type: "http", method: "POST", path: "/api/quote" },
      { id: "sum", kind: "function", function: "pricing.total", inputs: { tax: 0.2 }, label: "Total" },
      { id: "reply", kind: "output", type: "response", inputs: { status: 200 } }
    ],
    [
      { from: "req.body.items", to: "sum.items" },
      { from: "sum", to: "reply" }
    ]
  );

describe("workflow specs", () => {
  it("round-trips nodes and connections through the shape Muse reads", () => {
    const d = base();
    expect(d.nodes.map(nodeToSpec)).toEqual([
      { id: "req", kind: "trigger", type: "http", method: "POST", path: "/api/quote" },
      { id: "sum", label: "Total", kind: "function", function: "pricing.total", inputs: { tax: 0.2 } },
      { id: "reply", kind: "output", type: "response", inputs: { status: 200 } }
    ]);
    expect(d.edges.map(edgeToConnection)).toEqual([
      { from: "req.body.items", to: "sum.items" },
      { from: "sum", to: "reply.body" }
    ]);
    expect(check(d, catalog)).toEqual({ errors: [], warnings: [] });
  });

  it("explains bad specs instead of saving them", () => {
    const problems: string[] = [];
    buildNode({ id: "x", kind: "function", function: "pricing.totl" }, catalog, problems);
    buildNode({ id: "y", kind: "block", block: "db_insert", inputs: { tabel: "a" } }, catalog, problems);
    buildNode({ id: "z", kind: "trigger", type: "http", inputs: { request: {} } }, catalog, problems);
    buildNode({ id: "a.b", kind: "input" }, catalog, problems);
    expect(problems).toEqual([
      "x: pricing has no function totl. It has: total.",
      "y: Insert row has no input \"tabel\" (it has table, row).",
      "z: \"request\" is filled in by Polymuse when the workflow runs; don't set it.",
      'Node id "a.b" must start with a letter and use letters, digits, - or _ (no dots).'
    ]);
  });

  it("edits part of a graph and leaves the rest (and the layout) alone", () => {
    const d = base();
    const r = applyChanges(
      d,
      [
        { op: "update", id: "sum", inputs: { tax: null }, label: "Subtotal" },
        { op: "add", node: { id: "save", kind: "block", block: "db_insert", inputs: { table: "quotes" } } },
        { op: "connect", from: "req.body", to: "save.row" },
        { op: "connect", from: "save", to: "reply.body" }
      ],
      catalog
    );
    expect(r.problems).toEqual([]);
    expect(r.notes).toEqual(["updated sum", "added save", "connected req.body → save.row", "connected save → reply.body (replacing sum)"]);
    const sum = r.doc.nodes.find((n) => n.id === "sum")!;
    expect(sum).toMatchObject({ label: "Subtotal", parameters: {}, position: { x: 340, y: 0 } });
    expect(r.doc.nodes.find((n) => n.id === "req")!.position).toEqual({ x: 0, y: 0 });
    // The new node lands next to what feeds it, not on top of anything.
    const save = r.doc.nodes.find((n) => n.id === "save")!;
    expect(save.position.x).toBe(340);
    expect(save.position.y).toBeGreaterThan(100);
    expect(d.nodes.find((n) => n.id === "sum")!.label).toBe("Total"); // the original is untouched
  });

  it("keeps the name apps use when an input is renamed", () => {
    const d = doc([{ id: "amount", kind: "input", type: "number", value: 3 }, { id: "show", kind: "output", type: "json" }], [{ from: "amount", to: "show" }]);
    const r = applyChanges(d, [{ op: "rename", id: "amount", newId: "qty" }], catalog);
    expect(r.doc.nodes[0]).toMatchObject({ id: "qty", key: "amount" });
    expect(r.doc.edges[0]).toMatchObject({ sourceNodeId: "qty" });
    expect(r.notes).toEqual(["renamed amount to qty (apps still call it amount)"]);
  });

  it("removes a node with its connections, and reports what's wrong", () => {
    const r = applyChanges(base(), [{ op: "remove", id: "sum" }, { op: "update", id: "nope", label: "x" }, { op: "disconnect", to: "reply.body" }], catalog);
    expect(r.notes).toEqual(["removed sum and its 2 connections"]);
    expect(r.problems).toEqual(['Change 2 (update): no node "nope".', "Change 3 (disconnect): nothing is connected to reply.body."]);
    expect(check(r.doc, catalog).errors).toEqual([]);
  });

  it("flags missing inputs and workflows with two triggers", () => {
    const d = doc(
      [
        { id: "a", kind: "trigger", type: "http", path: "/api/a" },
        { id: "b", kind: "trigger", type: "schedule", every: "5m" },
        { id: "sum", kind: "function", function: "pricing.total" }
      ],
      []
    );
    const c = check(d, catalog);
    expect(c.errors).toEqual(['sum: Total: required input "items" is not connected or set']);
    expect(c.warnings[0]).toMatch(/has 2 triggers/);
  });
});

describe("tool arguments", () => {
  it("accepts lists and objects a model sent as JSON text", async () => {
    const { decodeJsonArgs } = await import("../src/main/muse/tools");
    const spec = { type: "function", function: { name: "t", description: "", parameters: { type: "object", properties: { changes: { type: "array" }, inputs: { type: "object" }, name: { type: "string" } } } } };
    expect(decodeJsonArgs(spec as never, { changes: '[{"op":"remove","id":"a"}]', inputs: '{"x":1}', name: "[keep]" })).toEqual({ changes: [{ op: "remove", id: "a" }], inputs: { x: 1 }, name: "[keep]" });
    expect(decodeJsonArgs(spec as never, { changes: "not json", inputs: "[1]" })).toEqual({ changes: "not json", inputs: "[1]" });
  });
});

describe("model retries", () => {
  it("waits out a rate limit (Retry-After) and sends again", async () => {
    const { withRetry } = await import("../src/main/muse/model");
    const answers = [new Response("slow down", { status: 429, headers: { "retry-after": "0.01" } }), new Response("ok", { status: 200 })];
    const waits: number[] = [];
    const res = await withRetry(async () => answers.shift()!, undefined, (s) => waits.push(s));
    expect(res.status).toBe(200);
    expect(waits).toEqual([0.01]);
  });
  it("returns other errors straight away", async () => {
    const { withRetry } = await import("../src/main/muse/model");
    let calls = 0;
    const res = await withRetry(async () => (calls++, new Response("bad key", { status: 401 })));
    expect([res.status, calls]).toEqual([401, 1]);
  });
});
