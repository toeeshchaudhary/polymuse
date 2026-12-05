/**
 * Graftcode Gateway 1.5 wire convention, with tool shapes copied from real gg 1.5.2
 * output (see docs/GRAFTCODE.md): collections cross MCP as JSON text in both directions.
 */
import { describe, expect, it } from "vitest";
import { executeWorkflow, FunctionRegistry, type ServiceDefinition } from "@polymuse/core";
import { encodeToolArguments, isScalarOnlySchema, McpInvocationAdapter, normalizeToolResult, toolToFunction, type McpSession } from "../src";

const svc: ServiceDefinition = {
  id: "mod:py",
  name: "python-analytics",
  language: "python",
  integration: "mcp",
  endpoint: "http://127.0.0.1:8101/mcp",
  enabled: true,
  createdAt: "",
  updatedAt: ""
};

// What gg advertises for `def calculate_average(numbers: str) -> float` / untyped params.
const UNTYPED = { type: ["string", "integer", "number"] };
const ggTool = {
  name: "calculate_average",
  inputSchema: { type: "object", properties: { numbers: UNTYPED, places: { type: "integer" } }, required: ["numbers"] },
  outputSchema: { type: "object", properties: { value: { type: "number" } } }
};
const ggListTool = {
  name: "normalize_values",
  inputSchema: { type: "object", properties: { numbers: UNTYPED }, required: ["numbers"] },
  outputSchema: { type: "object", properties: { value: { type: "string" } } }
};

describe("wire convention", () => {
  it("recognises gg's scalar-only union as a JSON-text slot", () => {
    const def = toolToFunction(ggTool, svc);
    expect(isScalarOnlySchema(def.parameters.find((p) => p.name === "numbers")!.type)).toBe(true);
    expect(isScalarOnlySchema(def.parameters.find((p) => p.name === "places")!.type)).toBe(false);
  });

  it("encodes arrays and objects as JSON text, leaves scalars alone", () => {
    const def = toolToFunction(ggTool, svc);
    expect(encodeToolArguments(def, { numbers: [1, 2.5, 3], places: 2 })).toEqual({ numbers: "[1,2.5,3]", places: 2 });
    expect(encodeToolArguments(def, { numbers: { a: 1 } as never })).toEqual({ numbers: '{"a":1}' });
    expect(encodeToolArguments(def, { numbers: "already text" })).toEqual({ numbers: "already text" });
    expect(encodeToolArguments(def, { numbers: null as never })).toEqual({ numbers: null });
  });

  it("unwraps gg's structuredContent.value", () => {
    const def = toolToFunction(ggTool, svc);
    expect(normalizeToolResult({ structuredContent: { value: 4.25 }, content: [{ type: "text", text: "4.25" }] }, def)).toBe(4.25);
  });

  it("decodes JSON-text collections even from string-typed outputs", () => {
    const def = toolToFunction(ggListTool, svc);
    expect(normalizeToolResult({ structuredContent: { value: "[\n  0.0,\n  0.5,\n  1.0\n]" } }, def)).toEqual([0, 0.5, 1]);
    expect(normalizeToolResult({ content: [{ type: "text", text: '{"mean": 2}' }] }, def)).toEqual({ mean: 2 });
  });

  it("never touches scalar-looking strings", () => {
    const def = toolToFunction(ggListTool, svc);
    expect(normalizeToolResult({ structuredContent: { value: "Risk level: LOW (8.3 / 100)" } }, def)).toBe("Risk level: LOW (8.3 / 100)");
    expect(normalizeToolResult({ structuredContent: { value: "[not json" } }, def)).toBe("[not json");
    expect(normalizeToolResult({ structuredContent: { value: "42" } }, def)).toBe("42");
  });

  it("the MCP adapter sends JSON text over the wire and hands nodes real arrays", async () => {
    const registry = new FunctionRegistry();
    registry.register(toolToFunction(ggListTool, svc));
    const sent: Record<string, unknown>[] = [];
    const session: McpSession = {
      url: svc.endpoint!,
      listTools: async () => [],
      ping: async () => {},
      close: async () => {},
      callTool: async (_name, args) => {
        sent.push(args);
        const xs = JSON.parse(String(args.numbers)) as number[];
        const max = Math.max(...xs);
        return { structuredContent: { value: JSON.stringify(xs.map((x) => x / max)) } };
      }
    };
    const run = await executeWorkflow(
      { nodes: [{ id: "n", functionId: "mod:py::normalize_values", position: { x: 0, y: 0 }, parameters: { numbers: [2, 4] }, config: {} }], edges: [] },
      { resolve: (id) => registry.resolve(id), adapters: { mcp: new McpInvocationAdapter(() => session) } }
    );
    expect(run.status).toBe("success");
    expect(sent).toEqual([{ numbers: "[2,4]" }]);
    expect(run.results[0].output).toEqual([0.5, 1]);
  });
});
