import { describe, expect, it } from "vitest";
import { executeWorkflow, FunctionRegistry, type ServiceDefinition } from "@polymuse/core";
import {
  GraftInvocationAdapter,
  LocalInvocationAdapter,
  McpInvocationAdapter,
  graftFunctions,
  jsonSchemaToType,
  nativeFunctions,
  nativeId,
  normalizeToolResult,
  parseCsv,
  toolToFunction,
  type McpSession
} from "../src";

const svc: ServiceDefinition = {
  id: "py",
  name: "Python",
  language: "python",
  integration: "mcp",
  endpoint: "http://localhost:81/mcp",
  enabled: true,
  createdAt: "",
  updatedAt: ""
};

describe("schema normalizer", () => {
  it("converts the PRD example tool", () => {
    const def = toolToFunction(
      {
        name: "calculate_average",
        description: "Calculate the arithmetic mean",
        inputSchema: { type: "object", properties: { numbers: { type: "array", items: { type: "number" } } }, required: ["numbers"] }
      },
      svc
    );
    expect(def).toMatchObject({
      id: "py::calculate_average",
      remoteName: "calculate_average",
      displayName: "Calculate Average",
      language: "python",
      invocation: "mcp"
    });
    expect(def.parameters[0]).toMatchObject({ name: "numbers", type: { type: "array", items: { type: "number" } }, required: true });
    expect(def.output.type).toBe("unknown");
  });
  it("keeps unsupported constructs as unknown", () => {
    expect(jsonSchemaToType({ anyOf: [{ type: "string" }, { type: "number" }] }).type).toBe("unknown");
    expect(jsonSchemaToType({ anyOf: [{ type: "number" }, { type: "null" }] })).toEqual({ type: "number", nullable: true });
    expect(jsonSchemaToType({ type: ["integer", "null"] })).toEqual({ type: "integer", nullable: true });
  });
  it("unwraps {result: T} output schemas", () => {
    const def = toolToFunction(
      { name: "x", inputSchema: { type: "object" }, outputSchema: { type: "object", properties: { result: { type: "number" } } } },
      svc
    );
    expect(def.output).toEqual({ type: "number" });
  });
});

describe("result normalizer", () => {
  it("prefers structured content", () => {
    expect(normalizeToolResult({ structuredContent: { result: 4.5 }, content: [{ type: "text", text: "4.5" }] })).toBe(4.5);
    expect(normalizeToolResult({ structuredContent: { a: 1 } })).toEqual({ a: 1 });
  });
  it("parses JSON text only when valid and keeps plain text", () => {
    expect(normalizeToolResult({ content: [{ type: "text", text: "[1,2]" }] })).toEqual([1, 2]);
    expect(normalizeToolResult({ content: [{ type: "text", text: "HIGH" }] })).toBe("HIGH");
    expect(normalizeToolResult({ content: [{ type: "text", text: "{broken" }] })).toBe("{broken");
  });
  it("detects tool errors and binary content", () => {
    expect(() => normalizeToolResult({ isError: true, content: [{ type: "text", text: "boom" }] })).toThrow("boom");
    expect(() => normalizeToolResult({ content: [{ type: "image", data: "x" }] })).toThrow(/image/);
  });
});

describe("native functions", () => {
  it("parses CSV", () => {
    expect(parseCsv("amount\n10\n20")).toEqual([10, 20]);
    expect(parseCsv('a,b\n1,"x,y"')).toEqual([{ a: 1, b: "x,y" }]);
  });
});

describe("adapters through the executor", () => {
  it("runs native -> MCP -> Graft with positional graft args", async () => {
    const registry = new FunctionRegistry();
    nativeFunctions.forEach((f) => registry.register(f));
    registry.register(
      toolToFunction(
        {
          name: "calculate_average",
          inputSchema: { type: "object", properties: { numbers: { type: "array", items: { type: "number" } } }, required: ["numbers"] }
        },
        svc
      )
    );
    graftFunctions({
      serviceId: "tsg",
      name: "TS",
      language: "typescript",
      package: "@graft/x",
      export: "T",
      methods: [{ name: "scale", params: [{ name: "x", type: "number" }, { name: "k", type: "number" }], returns: "number" }]
    }).forEach((f) => registry.register(f));

    const session: McpSession = {
      url: "mem",
      listTools: async () => [],
      callTool: async (_n, args) => {
        const xs = args.numbers as number[];
        return { content: [{ type: "text", text: String(xs.reduce((a, b) => a + b) / xs.length) }] };
      },
      ping: async () => undefined,
      close: async () => undefined
    };
    const seen: unknown[] = [];
    const run = await executeWorkflow(
      {
        nodes: [
          { id: "in", functionId: nativeId("array_input"), position: { x: 0, y: 0 }, parameters: { value: [2, 4, 6] }, config: {} },
          { id: "avg", functionId: "py::calculate_average", position: { x: 0, y: 0 }, parameters: {}, config: {} },
          { id: "sc", functionId: "tsg::scale", position: { x: 0, y: 0 }, parameters: { k: 10 }, config: {} }
        ],
        edges: [
          { id: "e1", sourceNodeId: "in", sourceOutput: "result", targetNodeId: "avg", targetParameter: "numbers" },
          { id: "e2", sourceNodeId: "avg", sourceOutput: "result", targetNodeId: "sc", targetParameter: "x" }
        ]
      },
      {
        resolve: (id) => registry.resolve(id),
        adapters: {
          local: new LocalInvocationAdapter(),
          mcp: new McpInvocationAdapter(() => session),
          graft: new GraftInvocationAdapter(async (_s, _m, args) => {
            seen.push(args);
            return (args[0] as number) * (args[1] as number);
          })
        }
      }
    );
    expect(run.status).toBe("success");
    expect(seen).toEqual([[4, 10]]);
    expect(run.results.find((r) => r.nodeId === "sc")?.output).toBe(40);
  });

  it("fails gracefully when a service is disconnected", async () => {
    const registry = new FunctionRegistry();
    registry.register(toolToFunction({ name: "f", inputSchema: { type: "object" } }, svc));
    const run = await executeWorkflow(
      { nodes: [{ id: "a", functionId: "py::f", position: { x: 0, y: 0 }, parameters: {}, config: {} }], edges: [] },
      { resolve: (id) => registry.resolve(id), adapters: { mcp: new McpInvocationAdapter(() => undefined) } }
    );
    expect(run.results[0].error?.code).toBe("SERVICE_DISCONNECTED");
  });
});
