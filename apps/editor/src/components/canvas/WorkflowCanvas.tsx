import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type IsValidConnection
} from "@xyflow/react";
import { checkCompatibility, wouldCreateCycle } from "@polymuse/core";
import { functions } from "../../lib/runtime";
import { cx } from "../../lib/ui";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { toWorkflowEdges, useWorkspace, type PMEdge, type PMNode } from "../../stores/workspace";
import { FunctionNode } from "../nodes/FunctionNode";
import { CanvasToolbar } from "./CanvasToolbar";
import { useCanvasShortcuts } from "./useCanvasShortcuts";

const nodeTypes = { fn: FunctionNode };
export const DRAG_MIME = "application/polymuse-function";

export function WorkflowCanvas() {
  const nodes = useWorkspace((s) => s.nodes);
  const edges = useWorkspace((s) => s.edges);
  const viewport = useWorkspace((s) => s.viewport);
  const onNodesChange = useWorkspace((s) => s.onNodesChange);
  const onEdgesChange = useWorkspace((s) => s.onEdgesChange);
  const connect = useWorkspace((s) => s.connect);
  const addNode = useWorkspace((s) => s.addNode);
  const setViewport = useWorkspace((s) => s.setViewport);
  const docId = useWorkspace((s) => s.id);
  const results = useRuntime((s) => s.results);
  const notify = useRuntime((s) => s.notify);
  const rf = useReactFlow<PMNode, PMEdge>();
  const wrapper = useRef<HTMLDivElement>(null);
  useCanvasShortcuts();

  // Muse just placed this workflow: blocks arrive column by column, then the wires draw in.
  const insertAt = useUi((s) => s.insertAt);
  const [inserting, setInserting] = useState(false);
  useEffect(() => {
    if (!insertAt || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setInserting(true);
    const t = setTimeout(() => setInserting(false), 3200);
    return () => clearTimeout(t);
  }, [insertAt]);
  const delays = useMemo(() => {
    if (!inserting) return null;
    const xs = [...new Set(nodes.map((n) => Math.round(n.position.x / 40)))].sort((a, b) => a - b);
    const seen = new Map<number, number>();
    const d = new Map<string, number>();
    for (const n of [...nodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)) {
      const col = xs.indexOf(Math.round(n.position.x / 40));
      const row = seen.get(col) ?? 0;
      seen.set(col, row + 1);
      d.set(n.id, Math.min(col, 8) * 170 + Math.min(row, 6) * 60 + 150);
    }
    return d;
  }, [inserting, nodes]);
  const shownNodes = useMemo(
    () => (delays ? nodes.map((n) => ({ ...n, className: "pm-node-in", style: { ...n.style, ["--pm-d" as string]: `${delays.get(n.id) ?? 0}ms` } })) : nodes),
    [nodes, delays]
  );

  // Frame the whole graph whenever a different workspace is loaded.
  useEffect(() => {
    const t = setTimeout(() => {
      if (useWorkspace.getState().nodes.length) void rf.fitView({ padding: 0.12, duration: 0, maxZoom: 1 });
      else void rf.setViewport({ x: 0, y: 0, zoom: 1 });
    }, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  const styledEdges = useMemo<PMEdge[]>(
    () =>
      edges.map((e) => {
        const src = results[e.source]?.status;
        const dst = results[e.target]?.status;
        const className =
          src === "success" && dst === "running" ? "pm-flow" : dst === "blocked" ? "pm-blocked" : src === "success" ? "pm-success" : undefined;
        const path = e.data?.propertyPath;
        const d = delays?.get(e.source);
        return {
          ...e,
          className: d === undefined ? className : cx(className, "pm-edge-in"),
          ...(d === undefined ? {} : { style: { ...e.style, ["--pm-d" as string]: `${d + 320}ms` } }),
          label: path?.length ? `.${path.join(".")}` : undefined,
          labelStyle: { fill: "#cccccc", fontFamily: "var(--font-mono)", fontSize: 11 },
          labelBgStyle: { fill: "#181818" }
        };
      }),
    [edges, results, delays]
  );

  const isValidConnection: IsValidConnection<PMEdge> = useCallback(
    (c: PMEdge | Connection | Edge) => {
      if (!c.source || !c.target || !c.targetHandle) return false;
      const all = useWorkspace.getState().edges;
      if (all.some((e) => e.target === c.target && e.targetHandle === c.targetHandle)) return false;
      if (wouldCreateCycle(toWorkflowEdges(all), c.source, c.target)) return false;
      const ns = useWorkspace.getState().nodes;
      const src = functions.resolve(ns.find((n) => n.id === c.source)?.data.functionId ?? "");
      const dst = functions.resolve(ns.find((n) => n.id === c.target)?.data.functionId ?? "");
      const param = dst?.parameters.find((p) => p.name === c.targetHandle);
      if (!src || !param) return true;
      return checkCompatibility(src.output, param.type) !== "incompatible";
    },
    []
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const err = connect(c);
      if (err) notify(err, "error");
    },
    [connect, notify]
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      const fnId = e.dataTransfer.getData(DRAG_MIME);
      if (!fnId) return;
      e.preventDefault();
      const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addNode(fnId, { x: pos.x - 115, y: pos.y - 30 });
    },
    [rf, addNode]
  );

  return (
    <div ref={wrapper} className="relative h-full w-full" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }} onDrop={onDrop}>
      <ReactFlow<PMNode, PMEdge>
        nodes={shownNodes}
        edges={styledEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        defaultViewport={viewport}
        onMoveEnd={(_, v) => setViewport(v)}
        minZoom={0.15}
        maxZoom={2}
        snapToGrid
        snapGrid={[10, 10]}
        forceColorMode="dark"
        deleteKeyCode={["Delete", "Backspace"]}
        multiSelectionKeyCode={["Shift", "Meta", "Control"]}
        panActivationKeyCode="Space"
        proOptions={{ hideAttribution: true }}
        defaultEdgeOptions={{ type: "default" }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#2e2e2e" />
        <Controls position="bottom-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          maskColor="rgba(24,24,24,0.7)"
          style={{ width: 160, height: 100 }}
          nodeColor={(n) => {
            if (n.selected) return "#0078d4";
            const def = functions.resolve((n as PMNode).data.functionId);
            const st = useRuntime.getState().results[n.id]?.status;
            return !def || st === "failed" ? "#f85149" : "#4a4a4a";
          }}
          nodeStrokeWidth={0}
        />
        <CanvasToolbar />
      </ReactFlow>
      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="text-center">
            <div className="font-brand text-2xl tracking-tight text-text/80">Different languages. One canvas.</div>
            <div className="mt-2 text-muted">Connect a Graftcode service, then drag functions here. Or load a template from the workspace menu.</div>
            <div className="mt-1 font-mono text-[11px] text-muted/70">Ctrl+K command palette</div>
          </div>
        </div>
      )}
    </div>
  );
}
