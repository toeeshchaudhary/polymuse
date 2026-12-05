import { create } from "zustand";
import type { Connection, Edge, EdgeChangeset, Node, NodeChangeset, Viewport } from "@xyflow/react";
import {
  RESULT_PORT,
  createEmptyWorkflow,
  createId,
  wouldCreateCycle,
  type ServiceDefinition,
  type WorkflowApp,
  type WorkflowDocument,
  type WorkflowEdge,
  type WorkflowNode,
  type WorkflowValue
} from "@polymuse/core";
import { functions } from "../lib/runtime";

export interface PMNodeData extends Record<string, unknown> {
  functionId: string;
  functionVersion?: string;
  label?: string;
  /** Stable name apps and the API use for an input, output or trigger block. */
  key?: string;
  parameters: Record<string, WorkflowValue>;
  config: WorkflowNode["config"];
}
export type PMNode = Node<PMNodeData, "fn">;
export interface PMEdgeData extends Record<string, unknown> {
  propertyPath?: string[];
}
export type PMEdge = Edge<PMEdgeData>;

interface Snapshot {
  nodes: PMNode[];
  edges: PMEdge[];
}

interface WorkspaceState {
  id: string;
  name: string;
  description?: string;
  app?: WorkflowApp;
  createdAt: string;
  services: ServiceDefinition[];
  nodes: PMNode[];
  edges: PMEdge[];
  viewport: Viewport;
  revision: number; // bumps on every persisted change (autosave trigger)
  savedRevision: number;
  past: Snapshot[];
  future: Snapshot[];
  clipboard?: Snapshot;

  onNodesChange: (changes: NodeChangeset<PMNode>) => void;
  onEdgesChange: (changes: EdgeChangeset<PMEdge>) => void;
  connect: (c: Connection) => string | null;
  addNode: (functionId: string, position: { x: number; y: number }, parameters?: Record<string, WorkflowValue>) => string;
  updateNodeData: (id: string, patch: Partial<PMNodeData>, history?: boolean) => void;
  setParameter: (id: string, name: string, value: WorkflowValue | undefined) => void;
  setEdgePath: (id: string, path: string[] | undefined) => void;
  deleteSelected: () => void;
  selectOnly: (nodeId: string | null) => void;
  setViewport: (v: Viewport) => void;
  setName: (name: string) => void;
  setNodes: (nodes: PMNode[]) => void;
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => void;
  paste: () => void;
  upsertService: (s: ServiceDefinition) => void;
  removeService: (id: string) => void;
  load: (doc: WorkflowDocument) => void;
  toDocument: () => WorkflowDocument;
  markSaved: (rev: number) => void;
}

const MAX_HISTORY = 100;

export function toFlowNode(n: WorkflowNode): PMNode {
  return {
    id: n.id,
    type: "fn",
    position: n.position,
    data: {
      functionId: n.functionId,
      functionVersion: n.functionVersion,
      label: n.label,
      key: n.key,
      parameters: n.parameters,
      config: n.config
    }
  };
}

export function toFlowEdge(e: WorkflowEdge): PMEdge {
  return {
    id: e.id,
    source: e.sourceNodeId,
    sourceHandle: e.sourceOutput,
    target: e.targetNodeId,
    targetHandle: e.targetParameter,
    data: e.propertyPath?.length ? { propertyPath: e.propertyPath } : {}
  };
}

export function toWorkflowNodes(nodes: PMNode[]): WorkflowNode[] {
  return nodes.map((n) => ({
    id: n.id,
    ...(n.data.key ? { key: n.data.key } : {}),
    functionId: n.data.functionId,
    ...(n.data.functionVersion ? { functionVersion: n.data.functionVersion } : {}),
    ...(n.data.label ? { label: n.data.label } : {}),
    position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    parameters: n.data.parameters,
    config: n.data.config
  }));
}

export function toWorkflowEdges(edges: PMEdge[]): WorkflowEdge[] {
  return edges.map((e) => ({
    id: e.id,
    sourceNodeId: e.source,
    sourceOutput: e.sourceHandle ?? RESULT_PORT,
    targetNodeId: e.target,
    targetParameter: e.targetHandle ?? "",
    ...(e.data?.propertyPath?.length ? { propertyPath: e.data.propertyPath } : {})
  }));
}

const strip = (nodes: PMNode[]) => nodes.map(({ selected: _s, dragging: _d, ...n }) => n as PMNode);

const initial = createEmptyWorkflow("untitled");

export const useWorkspace = create<WorkspaceState>((set, get) => {
  const push = () => {
    const { nodes, edges, past } = get();
    set({ past: [...past.slice(-MAX_HISTORY + 1), { nodes: strip(nodes), edges }], future: [] });
  };
  const touch = () => set((s) => ({ revision: s.revision + 1 }));

  return {
    id: initial.id,
    name: initial.name,
    createdAt: initial.createdAt,
    services: [],
    nodes: [],
    edges: [],
    viewport: initial.viewport,
    revision: 0,
    savedRevision: 0,
    past: [],
    future: [],

    onNodesChange: (changes) => {
      const list = changes.toArray();
      const structural = list.some((c) => c.type === "remove");
      const dragEnd = list.some((c) => c.type === "position" && c.dragging === false);
      if (structural) push();
      set({ nodes: changes.applyTo(get().nodes) });
      if (structural) {
        const ids = new Set(get().nodes.map((n) => n.id));
        set({ edges: get().edges.filter((e) => ids.has(e.source) && ids.has(e.target)) });
      }
      if (structural || dragEnd) touch();
    },

    onEdgesChange: (changes) => {
      const structural = changes.toArray().some((c) => c.type === "remove");
      if (structural) push();
      set({ edges: changes.applyTo(get().edges) });
      if (structural) touch();
    },

    connect: (c) => {
      if (!c.source || !c.target || !c.targetHandle) return "Invalid connection";
      const edges = get().edges;
      if (edges.some((e) => e.target === c.target && e.targetHandle === c.targetHandle)) {
        return "That input is already connected. Remove the existing connection first.";
      }
      if (wouldCreateCycle(toWorkflowEdges(edges), c.source, c.target)) return "That connection would create a cycle";
      push();
      const edge: PMEdge = {
        id: createId("e"),
        source: c.source,
        sourceHandle: c.sourceHandle ?? RESULT_PORT,
        target: c.target,
        targetHandle: c.targetHandle,
        data: {}
      };
      set({ edges: [...edges, edge] });
      touch();
      return null;
    },

    addNode: (functionId, position, parameters) => {
      push();
      const def = functions.resolve(functionId);
      const id = createId("n");
      const defaults: Record<string, WorkflowValue> = {};
      // Input nodes start with their default literal so they're runnable immediately.
      if (def?.role === "input") for (const p of def.parameters) if (p.defaultValue !== undefined) defaults[p.name] = p.defaultValue;
      const node: PMNode = {
        id,
        type: "fn",
        position,
        selected: true,
        data: {
          functionId: def?.id ?? functionId,
          functionVersion: def?.schemaFingerprint,
          parameters: { ...defaults, ...(parameters ?? {}) },
          config: {}
        }
      };
      set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), node] });
      touch();
      return id;
    },

    updateNodeData: (id, patch, history = true) => {
      if (history) push();
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) });
      touch();
    },

    setParameter: (id, name, value) => {
      set({
        nodes: get().nodes.map((n) => {
          if (n.id !== id) return n;
          const parameters = { ...n.data.parameters };
          if (value === undefined) delete parameters[name];
          else parameters[name] = value;
          return { ...n, data: { ...n.data, parameters } };
        })
      });
      touch();
    },

    setEdgePath: (id, path) => {
      push();
      set({ edges: get().edges.map((e) => (e.id === id ? { ...e, data: { ...e.data, propertyPath: path?.length ? path : undefined } } : e)) });
      touch();
    },

    deleteSelected: () => {
      const { nodes, edges } = get();
      const gone = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
      const edgeGone = new Set(edges.filter((e) => e.selected).map((e) => e.id));
      if (!gone.size && !edgeGone.size) return;
      push();
      set({
        nodes: nodes.filter((n) => !gone.has(n.id)),
        edges: edges.filter((e) => !edgeGone.has(e.id) && !gone.has(e.source) && !gone.has(e.target))
      });
      touch();
    },

    selectOnly: (nodeId) =>
      set({
        nodes: get().nodes.map((n) => ({ ...n, selected: n.id === nodeId })),
        edges: get().edges.map((e) => ({ ...e, selected: false }))
      }),

    setViewport: (viewport) => set({ viewport }),
    setName: (name) => {
      set({ name: name.trim() || "untitled" });
      touch();
    },
    setNodes: (nodes) => {
      push();
      set({ nodes });
      touch();
    },
    checkpoint: () => push(),

    undo: () => {
      const { past, future, nodes, edges } = get();
      const prev = past.at(-1);
      if (!prev) return;
      set({ past: past.slice(0, -1), future: [{ nodes: strip(nodes), edges }, ...future], nodes: prev.nodes, edges: prev.edges });
      touch();
    },
    redo: () => {
      const { past, future, nodes, edges } = get();
      const next = future[0];
      if (!next) return;
      set({ future: future.slice(1), past: [...past, { nodes: strip(nodes), edges }], nodes: next.nodes, edges: next.edges });
      touch();
    },

    copy: () => {
      const { nodes, edges } = get();
      const sel = nodes.filter((n) => n.selected);
      const ids = new Set(sel.map((n) => n.id));
      set({ clipboard: { nodes: strip(sel), edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)) } });
    },
    paste: () => {
      const clip = get().clipboard;
      if (!clip?.nodes.length) return;
      push();
      const map = new Map(clip.nodes.map((n) => [n.id, createId("n")]));
      const nodes = clip.nodes.map((n) => ({
        ...n,
        id: map.get(n.id)!,
        selected: true,
        position: { x: n.position.x + 40, y: n.position.y + 40 },
        data: structuredClone(n.data)
      }));
      const edges = clip.edges.map((e) => ({ ...e, id: createId("e"), source: map.get(e.source)!, target: map.get(e.target)!, selected: false }));
      set({
        nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), ...nodes],
        edges: [...get().edges, ...edges],
        clipboard: { nodes: nodes.map((n) => ({ ...n, selected: false })), edges }
      });
      touch();
    },

    upsertService: (s) => {
      const list = get().services;
      set({ services: list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s] });
      touch();
    },
    removeService: (id) => {
      set({ services: get().services.filter((s) => s.id !== id) });
      touch();
    },

    load: (doc) =>
      set((s) => ({
        id: doc.id,
        name: doc.name,
        description: doc.description,
        app: doc.app,
        createdAt: doc.createdAt,
        services: doc.services,
        nodes: doc.nodes.map(toFlowNode),
        edges: doc.edges.map(toFlowEdge),
        viewport: doc.viewport,
        past: [],
        future: [],
        revision: s.revision + 1,
        savedRevision: s.revision + 1
      })),

    toDocument: () => {
      const s = get();
      return {
        schemaVersion: 1,
        id: s.id,
        name: s.name,
        description: s.description,
        ...(s.app ? { app: s.app } : {}),
        services: s.services,
        nodes: toWorkflowNodes(s.nodes),
        edges: toWorkflowEdges(s.edges),
        viewport: s.viewport,
        createdAt: s.createdAt,
        updatedAt: new Date().toISOString()
      };
    },

    markSaved: (rev) => set({ savedRevision: rev })
  };
});
