import { describe, expect, it } from "vitest";
import {
  EventBus,
  FunctionRegistry,
  PolymuseError,
  ResultStore,
  Scheduler,
  checkCompatibility,
  executeWorkflow,
  getPath,
  outcome,
  parseWorkflowDocument,
  resolveInputs,
  topologicalSort,
  validateWorkflow,
  wouldCreateCycle,
  type FunctionDefinition,
  type InvocationAdapter,
  type WorkflowEdge,
  type WorkflowNode
} from "../src";

const num = { type: "number" as const };
const arr = { type: "array" as const, items: num };

const defs: FunctionDefinition[] = [
  { id: "n::input", serviceId: "n", remoteName: "input", displayName: "Input", language: "native", invocation: "local", parameters: [{ name: "value", type: { type: "unknown" }, required: true }], output: { type: "unknown" }, role: "input" },
  { id: "py::avg", serviceId: "py", remoteName: "calculate_average", displayName: "Average", language: "python", invocation: "mcp", parameters: [{ name: "numbers", type: arr, required: true }], output: num, isIdempotent: true },
  { id: "py::sum", serviceId: "py", remoteName: "calculate_sum", displayName: "Sum", language: "python", invocation: "mcp", parameters: [{ name: "numbers", type: arr, required: true }], output: num },
  { id: "ts::add", serviceId: "ts", remoteName: "add", displayName: "Add", language: "typescript", invocation: "graft", parameters: [{ name: "a", type: num, required: true }, { name: "b", type: num, required: false, defaultValue: 10 }], output: num },
  { id: "ts::boom", serviceId: "ts", remoteName: "boom", displayName: "Boom", language: "typescript", invocation: "graft", parameters: [{ name: "x", type: num, required: true }], output: num },
  { id: "ts::text", serviceId: "ts", remoteName: "text", displayName: "Text", language: "typescript", invocation: "graft", parameters: [{ name: "s", type: { type: "string" }, required: true }], output: { type: "string" } }
];

const registry = new FunctionRegistry();
defs.forEach((d) => registry.register(d));
const resolve = (id: string) => registry.resolve(id);

const node = (id: string, functionId: string, parameters = {}, config = {}): WorkflowNode => ({
  id,
  functionId,
  position: { x: 0, y: 0 },
  parameters,
  config
});
const edge = (id: string, s: string, t: string, param: string, propertyPath?: string[]): WorkflowEdge => ({
  id,
  sourceNodeId: s,
  sourceOutput: "result",
  targetNodeId: t,
  targetParameter: param,
  propertyPath
});

const calls: string[] = [];
const local: InvocationAdapter = { kind: "local", invoke: async (_d, i) => i.value };
const mcp: InvocationAdapter = {
  kind: "mcp",
  invoke: async (d, i) => {
    calls.push(d.remoteName);
    const xs = i.numbers as number[];
    const v = d.remoteName === "calculate_sum" ? xs.reduce((a, b) => a + b, 0) : xs.reduce((a, b) => a + b, 0) / xs.length;
    return outcome(v, { content: [{ type: "text", text: String(v) }] });
  }
};
const graft: InvocationAdapter = {
  kind: "graft",
  invoke: async (d, i) => {
    calls.push(d.remoteName);
    if (d.remoteName === "boom") throw new PolymuseError("REMOTE_ERROR", "kaboom");
    if (d.remoteName === "text") return String(i.s);
    return (i.a as number) + (i.b as number);
  }
};
const adapters = { local, mcp, graft };

describe("topology", () => {
  it("orders by dependency", () => {
    const nodes = [node("c", "ts::add"), node("a", "n::input"), node("b", "py::avg")];
    const edges = [edge("e1", "a", "b", "numbers"), edge("e2", "b", "c", "a")];
    expect(topologicalSort(nodes, edges).order).toEqual(["a", "b", "c"]);
  });
  it("detects cycles", () => {
    const nodes = [node("a", "ts::add"), node("b", "ts::add")];
    const edges = [edge("e1", "a", "b", "a"), edge("e2", "b", "a", "a")];
    expect(topologicalSort(nodes, edges).cyclic.sort()).toEqual(["a", "b"]);
    expect(wouldCreateCycle([edge("e1", "a", "b", "a")], "b", "a")).toBe(true);
    expect(wouldCreateCycle([edge("e1", "a", "b", "a")], "a", "b")).toBe(false);
  });
});

describe("validator", () => {
  it("rejects cyclic graphs", () => {
    const r = validateWorkflow(
      { nodes: [node("a", "ts::add"), node("b", "ts::add")], edges: [edge("e1", "a", "b", "a"), edge("e2", "b", "a", "a")] },
      resolve
    );
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => p.code === "CYCLE")).toBe(true);
  });
  it("rejects missing nodes and conflicting inputs", () => {
    const r = validateWorkflow(
      {
        nodes: [node("a", "n::input", { value: 1 }), node("b", "n::input", { value: 2 }), node("c", "ts::add")],
        edges: [edge("e1", "a", "c", "a"), edge("e2", "b", "c", "a"), edge("e3", "ghost", "c", "b")]
      },
      resolve
    );
    const codes = r.problems.map((p) => p.code);
    expect(codes).toContain("CONFLICTING_INPUTS");
    expect(codes).toContain("MISSING_SOURCE");
  });
  it("flags missing required input and unresolved functions", () => {
    const r = validateWorkflow({ nodes: [node("a", "py::avg"), node("b", "nope::x")], edges: [] }, resolve);
    expect(r.problems.map((p) => p.code)).toEqual(expect.arrayContaining(["MISSING_INPUT", "UNRESOLVED_FUNCTION"]));
    expect(r.unresolved).toEqual(["b"]);
  });
  it("flags incompatible port types", () => {
    const r = validateWorkflow(
      { nodes: [node("a", "ts::text", { s: "x" }), node("b", "py::avg")], edges: [edge("e1", "a", "b", "numbers")] },
      resolve
    );
    expect(r.problems.some((p) => p.code === "INCOMPATIBLE_TYPES")).toBe(true);
  });
  it("lets a module's text result (JSON) feed a list input, but not a graft's", () => {
    const pyRows: FunctionDefinition = { ...defs[5], id: "py::rows", serviceId: "py", invocation: "mcp", parameters: [] };
    const withRows = (id: string) => (id === "py::rows" ? pyRows : resolve(id));
    const r = validateWorkflow({ nodes: [node("a", "py::rows"), node("b", "py::avg")], edges: [edge("e1", "a", "b", "numbers")] }, withRows);
    expect(r.problems.filter((p) => p.code === "INCOMPATIBLE_TYPES")).toEqual([]);
  });
});

describe("compatibility", () => {
  it("follows the PRD table", () => {
    expect(checkCompatibility({ type: "integer" }, num)).toBe("compatible");
    expect(checkCompatibility(num, { type: "string" })).toBe("conversion");
    expect(checkCompatibility(num, { type: "integer" })).toBe("conversion");
    expect(checkCompatibility(arr, arr)).toBe("compatible");
    expect(checkCompatibility({ type: "array", items: { type: "string" } }, arr)).toBe("conversion");
    expect(checkCompatibility({ type: "unknown" }, arr)).toBe("runtime");
    expect(checkCompatibility({ type: "string" }, arr)).toBe("incompatible");
  });
});

describe("resolver", () => {
  it("connected > literal > default", () => {
    const store = new ResultStore();
    store.set({ nodeId: "src", runId: "r", status: "success", output: { stats: { mean: 5 } } });
    const n = node("t", "ts::add", { a: 1 });
    const d = registry.get("ts::add")!;
    expect(resolveInputs(n, d, [], (id) => store.get(id)).values).toEqual({ a: 1, b: 10 });
    const r = resolveInputs(n, d, [edge("e", "src", "t", "a", ["stats", "mean"])], (id) => store.get(id));
    expect(r.values).toEqual({ a: 5, b: 10 });
    expect(r.sources).toEqual({ a: "connection", b: "default" });
  });
  it("resolves nested and indexed paths", () => {
    expect(getPath({ a: [1, { b: 2 }] }, ["a", "1", "b"])).toBe(2);
    expect(getPath([1, 2, 3], ["-1"])).toBe(3);
    expect(getPath({ a: 1 }, ["x"])).toBeUndefined();
  });
});

describe("scheduler", () => {
  it("releases dependents and blocks after failure", () => {
    const nodes = [node("a", "x"), node("b", "x"), node("c", "x"), node("d", "x")];
    const s = new Scheduler(nodes, [edge("1", "a", "c", "p"), edge("2", "b", "c", "q"), edge("3", "c", "d", "p")]);
    expect(s.take()).toEqual(["a", "b"]);
    s.complete("a", true);
    expect(s.hasReady()).toBe(false);
    expect(s.complete("b", false).sort()).toEqual(["c", "d"]);
    expect(s.hasReady()).toBe(false);
  });
});

describe("executor", () => {
  it("runs a cross-language chain end to end", async () => {
    const bus = new EventBus();
    const events: string[] = [];
    bus.on((e) => events.push(e.type));
    const nodes = [node("in", "n::input", { value: [1, 2, 3, 6] }), node("avg", "py::avg"), node("add", "ts::add")];
    const edges = [edge("e1", "in", "avg", "numbers"), edge("e2", "avg", "add", "a")];
    const run = await executeWorkflow({ nodes, edges }, { resolve, adapters, bus });
    expect(run.status).toBe("success");
    expect(run.results.find((r) => r.nodeId === "add")?.output).toBe(13);
    expect(run.results.find((r) => r.nodeId === "avg")?.raw).toBeDefined();
    expect(events[0]).toBe("run:start");
    expect(events.at(-2)).toBe("run:complete");
  });

  it("blocks downstream on failure but keeps independent branches running", async () => {
    const nodes = [
      node("in", "n::input", { value: [2, 4] }),
      node("boom", "ts::boom", { x: 1 }),
      node("after", "ts::add"),
      node("sum", "py::sum")
    ];
    const edges = [edge("e1", "boom", "after", "a"), edge("e2", "in", "sum", "numbers")];
    const run = await executeWorkflow({ nodes, edges }, { resolve, adapters });
    const by = Object.fromEntries(run.results.map((r) => [r.nodeId, r]));
    expect(run.status).toBe("partial");
    expect(by.boom.status).toBe("failed");
    expect(by.boom.error).toMatchObject({ code: "REMOTE_ERROR", message: "kaboom" });
    expect(by.after.status).toBe("blocked");
    expect(by.sum.status).toBe("success");
    expect(by.sum.output).toBe(6);
  });

  it("rejects structurally invalid graphs without invoking anything", async () => {
    calls.length = 0;
    const nodes = [node("a", "ts::add", { a: 1 }), node("b", "ts::add")];
    const run = await executeWorkflow(
      { nodes, edges: [edge("e1", "a", "b", "a"), edge("e2", "b", "a", "a")] },
      { resolve, adapters }
    );
    expect(run.status).toBe("failed");
    expect(calls).toEqual([]);
  });

  it("validates runtime input types before invocation", async () => {
    const run = await executeWorkflow(
      { nodes: [node("in", "n::input", { value: "not numbers" }), node("avg", "py::avg")], edges: [edge("e", "in", "avg", "numbers")] },
      { resolve, adapters }
    );
    expect(run.results.find((r) => r.nodeId === "avg")?.error?.code).toBe("INVALID_INPUT");
  });

  it("times out slow calls and says remote work may continue", async () => {
    const slow: InvocationAdapter = { kind: "graft", invoke: () => new Promise((r) => setTimeout(() => r(1), 200)) };
    const run = await executeWorkflow(
      { nodes: [node("a", "ts::add", { a: 1 }, { timeoutMs: 20 })], edges: [] },
      { resolve, adapters: { ...adapters, graft: slow } }
    );
    expect(run.results[0].error?.code).toBe("TIMEOUT");
    expect(run.results[0].error?.message).toMatch(/may still complete/);
  });

  it("retries only idempotent functions", async () => {
    let n = 0;
    const flaky: InvocationAdapter = {
      kind: "mcp",
      invoke: async () => {
        n++;
        if (n < 3) throw new Error("flaky");
        return 42;
      }
    };
    const run = await executeWorkflow(
      { nodes: [node("a", "py::avg", { numbers: [1] }, { retryCount: 3 })], edges: [] },
      { resolve, adapters: { ...adapters, mcp: flaky } }
    );
    expect(run.results[0]).toMatchObject({ status: "success", output: 42, attempts: 3 });

    n = 0;
    const run2 = await executeWorkflow(
      { nodes: [node("a", "py::sum", { numbers: [1] }, { retryCount: 3 })], edges: [] },
      { resolve, adapters: { ...adapters, mcp: flaky } }
    );
    expect(run2.results[0].status).toBe("failed");
    expect(n).toBe(1);
  });

  it("runs a single node using cached upstream results", async () => {
    const store = new ResultStore();
    store.set({ nodeId: "avg", runId: "old", status: "success", output: 5 });
    const nodes = [node("in", "n::input", { value: [5] }), node("avg", "py::avg"), node("add", "ts::add")];
    const edges = [edge("e1", "in", "avg", "numbers"), edge("e2", "avg", "add", "a")];
    const run = await executeWorkflow({ nodes, edges }, { resolve, adapters, store, only: ["add"] });
    expect(run.results).toHaveLength(1);
    expect(run.results[0].output).toBe(15);
  });

  it("supports parallel execution without changing the format", async () => {
    const nodes = [node("a", "ts::add", { a: 1 }), node("b", "ts::add", { a: 2 }), node("c", "ts::add", { a: 3 })];
    const run = await executeWorkflow({ nodes, edges: [] }, { resolve, adapters, concurrency: 3 });
    expect(run.status).toBe("success");
    expect(run.results.map((r) => r.output)).toEqual([11, 12, 13]);
  });

  it("cancels remaining nodes", async () => {
    const ctrl = new AbortController();
    const slow: InvocationAdapter = {
      kind: "graft",
      invoke: () => {
        ctrl.abort();
        return new Promise((r) => setTimeout(() => r(1), 50));
      }
    };
    const run = await executeWorkflow(
      { nodes: [node("a", "ts::add", { a: 1 }), node("b", "ts::add")], edges: [edge("e", "a", "b", "a")] },
      { resolve, adapters: { ...adapters, graft: slow }, signal: ctrl.signal }
    );
    expect(run.status).toBe("cancelled");
  });
});

describe("registry", () => {
  it("re-binds nodes when remote naming differs", () => {
    const r = new FunctionRegistry();
    r.register({ ...defs[1], id: "py::Analytics.calculate_average", remoteName: "Analytics.calculate_average" });
    expect(r.resolve("py::calculate_average")?.remoteName).toBe("Analytics.calculate_average");
    expect(r.resolve("other::calculateAverage")?.remoteName).toBe("Analytics.calculate_average");
  });
});

describe("document schema", () => {
  it("rejects malformed imports", () => {
    expect(parseWorkflowDocument({ schemaVersion: 2 }).ok).toBe(false);
  });
});
