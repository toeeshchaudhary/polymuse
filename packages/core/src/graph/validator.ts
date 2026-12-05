import type { FunctionDefinition, WorkflowEdge, WorkflowNode } from "../schema/types";
import { RESULT_PORT } from "../schema/types";
import { checkCompatibility, formatType, validateValue } from "../schema/validation";
import { topologicalSort } from "./topology";

// Pre-execution validation (PRD §12.2).

export type ProblemSeverity = "error" | "warning" | "info";

export interface Problem {
  severity: ProblemSeverity;
  code: string;
  message: string;
  nodeId?: string;
  edgeId?: string;
}

export interface ValidationReport {
  ok: boolean;
  problems: Problem[];
  /** Topological order when the graph is acyclic. */
  order: string[];
  unresolved: string[];
}

export interface GraphLike {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export type FunctionResolver = (functionId: string) => FunctionDefinition | undefined;

export function validateWorkflow(graph: GraphLike, resolve: FunctionResolver): ValidationReport {
  const problems: Problem[] = [];
  const unresolved: string[] = [];
  const nodes = new Map<string, WorkflowNode>();

  for (const n of graph.nodes) {
    if (nodes.has(n.id)) {
      problems.push({ severity: "error", code: "DUPLICATE_NODE", message: `Duplicate node id "${n.id}"`, nodeId: n.id });
    }
    nodes.set(n.id, n);
  }

  const edgeIds = new Set<string>();
  const incoming = new Map<string, WorkflowEdge>(); // `${node}.${param}` → edge
  for (const e of graph.edges) {
    if (edgeIds.has(e.id)) {
      problems.push({ severity: "error", code: "DUPLICATE_EDGE", message: `Duplicate edge id "${e.id}"`, edgeId: e.id });
    }
    edgeIds.add(e.id);
    if (!nodes.has(e.sourceNodeId)) {
      problems.push({ severity: "error", code: "MISSING_SOURCE", message: `Edge ${e.id} references missing source node "${e.sourceNodeId}"`, edgeId: e.id });
    }
    if (!nodes.has(e.targetNodeId)) {
      problems.push({ severity: "error", code: "MISSING_TARGET", message: `Edge ${e.id} references missing target node "${e.targetNodeId}"`, edgeId: e.id });
    }
    const key = `${e.targetNodeId}.${e.targetParameter}`;
    if (incoming.has(key)) {
      problems.push({
        severity: "error",
        code: "CONFLICTING_INPUTS",
        message: `Parameter "${e.targetParameter}" has more than one incoming connection`,
        nodeId: e.targetNodeId,
        edgeId: e.id
      });
    }
    incoming.set(key, e);
  }

  const { order, cyclic } = topologicalSort(graph.nodes, graph.edges);
  if (cyclic.length) {
    problems.push({
      severity: "error",
      code: "CYCLE",
      message: `Circular dependency between: ${cyclic.join(", ")}`
    });
    for (const id of cyclic) problems.push({ severity: "error", code: "CYCLE", message: "Node is part of a cycle", nodeId: id });
  }

  for (const n of graph.nodes) {
    if (n.config.disabled) continue;
    const def = resolve(n.functionId);
    if (!def) {
      unresolved.push(n.id);
      problems.push({
        severity: "error",
        code: "UNRESOLVED_FUNCTION",
        message: `Function "${n.functionId}" is not available. Connect or refresh its service.`,
        nodeId: n.id
      });
      continue;
    }
    if (n.functionVersion && def.schemaFingerprint && n.functionVersion !== def.schemaFingerprint) {
      problems.push({
        severity: "warning",
        code: "SCHEMA_CHANGED",
        message: `${def.displayName}: function signature changed since this node was created. Review its inputs.`,
        nodeId: n.id
      });
    }
    const paramNames = new Set(def.parameters.map((p) => p.name));
    for (const p of def.parameters) {
      const edge = incoming.get(`${n.id}.${p.name}`);
      if (edge) {
        const src = nodes.get(edge.sourceNodeId);
        const srcDef = src ? resolve(src.functionId) : undefined;
        if (srcDef && !edge.propertyPath?.length) {
          // Module functions take lists and objects through text parameters (encoded as JSON).
          const jsonText =
            (def.invocation === "mcp" && p.type.type === "string" && ["array", "object", "unknown"].includes(srcDef.output.type)) ||
            // ...and return them as text that Polymuse decodes, so a "str" result can feed a list or object input.
            // (If it turns out to be plain text, the run says so at that node.)
            (srcDef.invocation === "mcp" && srcDef.output.type === "string" && ["array", "object"].includes(p.type.type));
          const c = jsonText ? "compatible" : checkCompatibility(srcDef.output, p.type);
          if (c === "incompatible") {
            problems.push({
              severity: "error",
              code: "INCOMPATIBLE_TYPES",
              message: `${srcDef.displayName} outputs ${formatType(srcDef.output)} but ${def.displayName}.${p.name} expects ${formatType(p.type)}`,
              nodeId: n.id,
              edgeId: edge.id
            });
          } else if (c === "conversion") {
            problems.push({
              severity: "warning",
              code: "CONVERSION_REQUIRED",
              message: `${formatType(srcDef.output)} → ${formatType(p.type)} for ${def.displayName}.${p.name} may need a conversion`,
              nodeId: n.id,
              edgeId: edge.id
            });
          }
        }
        continue;
      }
      const literal = n.parameters[p.name];
      if (literal !== undefined) {
        const jsonText = def.invocation === "mcp" && p.type.type === "string" && literal !== null && typeof literal === "object";
        const msg = jsonText ? null : validateValue(literal, p.type, p.name);
        if (msg) problems.push({ severity: "error", code: "INVALID_LITERAL", message: `${def.displayName}: ${msg}`, nodeId: n.id });
        continue;
      }
      if (p.defaultValue !== undefined || !p.required) continue;
      problems.push({
        severity: "error",
        code: "MISSING_INPUT",
        message: `${def.displayName}: required input "${p.name}" is not connected or set`,
        nodeId: n.id
      });
    }
    for (const e of graph.edges) {
      if (e.targetNodeId === n.id && !paramNames.has(e.targetParameter)) {
        problems.push({
          severity: "error",
          code: "UNKNOWN_PARAMETER",
          message: `${def.displayName} has no parameter "${e.targetParameter}"`,
          nodeId: n.id,
          edgeId: e.id
        });
      }
      if (e.sourceNodeId === n.id && e.sourceOutput !== RESULT_PORT) {
        problems.push({ severity: "error", code: "UNKNOWN_OUTPUT", message: `Unknown output "${e.sourceOutput}"`, edgeId: e.id, nodeId: n.id });
      }
    }
  }

  return {
    ok: !problems.some((p) => p.severity === "error"),
    problems,
    order: cyclic.length ? [] : order,
    unresolved
  };
}
