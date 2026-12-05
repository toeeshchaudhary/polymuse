import dagre from "@dagrejs/dagre";
import type { PMEdge, PMNode } from "../stores/workspace";

/** Left-to-right automatic layout (VE10). Uses measured sizes when available. */
export function autoLayout(nodes: PMNode[], edges: PMEdge[]): PMNode[] {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 36, ranksep: 90, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) {
    g.setNode(n.id, { width: n.measured?.width ?? 260, height: n.measured?.height ?? 140 });
  }
  for (const e of edges) g.setEdge(e.source, e.target);
  dagre.layout(g);
  return nodes.map((n) => {
    const p = g.node(n.id);
    const w = n.measured?.width ?? 260;
    const h = n.measured?.height ?? 140;
    return { ...n, position: { x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2) } };
  });
}
