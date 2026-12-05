import type {
  FunctionDefinition,
  NodeExecutionResult,
  WorkflowEdge,
  WorkflowNode,
  WorkflowValue
} from "../schema/types";
import { PolymuseError } from "../schema/types";

// Input resolution (PRD §12.4): connected value > configured literal > default value.

export function getPath(value: WorkflowValue | undefined, path: string[] | undefined): WorkflowValue | undefined {
  if (!path?.length) return value;
  let cur: WorkflowValue | undefined = value;
  for (const seg of path) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    if (Array.isArray(cur)) {
      const i = Number(seg);
      if (!Number.isInteger(i)) return undefined;
      cur = cur[i < 0 ? cur.length + i : i];
    } else {
      cur = (cur as Record<string, WorkflowValue>)[seg];
    }
  }
  return cur;
}

export type InputSource = "connection" | "literal" | "default";

export interface ResolvedInputs {
  values: Record<string, WorkflowValue>;
  sources: Record<string, InputSource>;
}

export function resolveInputs(
  node: WorkflowNode,
  def: FunctionDefinition,
  edges: WorkflowEdge[],
  getResult: (nodeId: string) => NodeExecutionResult | undefined,
  /** Treat inputs from skipped branches as missing instead of failing. */
  acceptsSkipped = false
): ResolvedInputs {
  const values: Record<string, WorkflowValue> = {};
  const sources: Record<string, InputSource> = {};

  for (const p of def.parameters) {
    const edge = edges.find((e) => e.targetNodeId === node.id && e.targetParameter === p.name);
    if (edge) {
      const upstream = getResult(edge.sourceNodeId);
      if (acceptsSkipped && upstream?.status === "skipped") continue;
      if (!upstream || upstream.status !== "success") {
        throw new PolymuseError(
          "UPSTREAM_NOT_READY",
          `Input "${p.name}" depends on node ${edge.sourceNodeId}, which has no successful result`
        );
      }
      const v = getPath(upstream.output, edge.propertyPath);
      if (v === undefined) {
        throw new PolymuseError(
          "PROPERTY_NOT_FOUND",
          `Input "${p.name}": path ${(edge.propertyPath ?? []).join(".") || "(root)"} not found in upstream output`
        );
      }
      values[p.name] = v;
      sources[p.name] = "connection";
      continue;
    }
    if (node.parameters[p.name] !== undefined) {
      values[p.name] = node.parameters[p.name];
      sources[p.name] = "literal";
      continue;
    }
    if (p.defaultValue !== undefined) {
      values[p.name] = p.defaultValue;
      sources[p.name] = "default";
      continue;
    }
    if (p.required) {
      throw new PolymuseError("MISSING_INPUT", `Required input "${p.name}" is not connected or set`);
    }
  }
  return { values, sources };
}
