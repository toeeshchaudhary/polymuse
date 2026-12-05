import type { WorkflowEdge, WorkflowNode } from "../schema/types";

export interface TopologyResult {
  order: string[];
  /** Node ids that could not be ordered because they sit on (or behind) a cycle. */
  cyclic: string[];
}

/** Kahn's algorithm, O(V+E). Stable: ties are broken by original node order. */
export function topologicalSort(nodes: WorkflowNode[], edges: WorkflowEdge[]): TopologyResult {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const indegree = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const out = new Map<string, string[]>(nodes.map((n) => [n.id, []]));

  for (const e of edges) {
    if (!index.has(e.sourceNodeId) || !index.has(e.targetNodeId)) continue;
    out.get(e.sourceNodeId)!.push(e.targetNodeId);
    indegree.set(e.targetNodeId, indegree.get(e.targetNodeId)! + 1);
  }

  const ready = nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (ready.length) {
    ready.sort((a, b) => index.get(a)! - index.get(b)!);
    const id = ready.shift()!;
    order.push(id);
    for (const next of out.get(id)!) {
      const d = indegree.get(next)! - 1;
      indegree.set(next, d);
      if (d === 0) ready.push(next);
    }
  }
  const placed = new Set(order);
  return { order, cyclic: nodes.filter((n) => !placed.has(n.id)).map((n) => n.id) };
}

/** Would adding source→target create a cycle? (target already reaches source) */
export function wouldCreateCycle(edges: WorkflowEdge[], sourceId: string, targetId: string): boolean {
  if (sourceId === targetId) return true;
  const out = new Map<string, string[]>();
  for (const e of edges) {
    if (!out.has(e.sourceNodeId)) out.set(e.sourceNodeId, []);
    out.get(e.sourceNodeId)!.push(e.targetNodeId);
  }
  const stack = [targetId];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (id === sourceId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(out.get(id) ?? []));
  }
  return false;
}

export function upstreamOf(edges: WorkflowEdge[], nodeId: string): string[] {
  return [...new Set(edges.filter((e) => e.targetNodeId === nodeId).map((e) => e.sourceNodeId))];
}

export function downstreamClosure(edges: WorkflowEdge[], nodeId: string): Set<string> {
  const result = new Set<string>();
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop()!;
    for (const e of edges) {
      if (e.sourceNodeId === id && !result.has(e.targetNodeId)) {
        result.add(e.targetNodeId);
        stack.push(e.targetNodeId);
      }
    }
  }
  return result;
}
