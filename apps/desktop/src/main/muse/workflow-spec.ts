/**
 * The shape Muse reads and writes workflows in. get_workflow returns nodes as specs and
 * connections as { from, to }; save_workflow and edit_workflow accept the same shapes, so Muse
 * can read a graph, change a few nodes and write it back without retyping the rest.
 *
 *   { id: "total", kind: "function", function: "pricing.total", inputs: { tax: 0.2 }, label: "Total" }
 *   { id: "req", kind: "trigger", type: "http", method: "POST", path: "/api/orders" }
 *   { id: "save", kind: "block", block: "db_insert", inputs: { table: "orders" } }
 *   { id: "amount", kind: "input", type: "number", value: 120, key: "amount" }
 *   { id: "reply", kind: "output", type: "response", inputs: { status: 201 } }
 *   connection: { from: "req.body.items", to: "total.items" }   (from may reach into a field)
 *
 * Pure: no Electron, no I/O. The tools supply the catalog of functions and blocks.
 */
import { validateWorkflow, type FunctionDefinition, type WorkflowDocument, type WorkflowEdge, type WorkflowNode, type WorkflowValue } from "@polymuse/core";

export const NATIVE = "polymuse.native::";
export const INPUT_BLOCK: Record<string, string> = { number: "number_input", text: "text_input", list: "array_input", json: "json_input", csv: "csv_input", boolean: "boolean_input" };
export const OUTPUT_BLOCK: Record<string, string> = { visual: "visual_output", image: "visual_output", text: "text_output", json: "json_output", table: "table_output", chart: "chart_output", response: "http_response" };
const TRIGGER_BLOCK: Record<string, string> = { http: "http_trigger", schedule: "schedule_trigger" };
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
/** Problems that make a workflow wrong, not just incomplete. */
const BLOCKING = new Set(["DUPLICATE_NODE", "DUPLICATE_EDGE", "MISSING_SOURCE", "MISSING_TARGET", "CYCLE", "CONFLICTING_INPUTS", "INCOMPATIBLE_TYPES", "UNKNOWN_PARAMETER", "UNKNOWN_OUTPUT", "UNRESOLVED_FUNCTION", "MISSING_INPUT", "INVALID_LITERAL"]);

export interface NodeSpec {
  id: string;
  kind: "input" | "output" | "function" | "block" | "trigger";
  label?: string;
  key?: string;
  type?: string;
  value?: WorkflowValue;
  function?: string;
  block?: string;
  inputs?: Record<string, WorkflowValue | null>;
  method?: string;
  path?: string;
  sample?: WorkflowValue;
  every?: string;
  enabled?: boolean;
  disabled?: boolean;
}

export interface Connection {
  from: string;
  to: string;
}

/** Every function and block a workflow can use, by functionId. */
export type Catalog = Map<string, FunctionDefinition>;

const blockName = (fid: string) => (fid.startsWith(NATIVE) ? fid.slice(NATIVE.length) : null);
const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Build one node from a spec. Position is left to the caller. */
export function buildNode(spec: NodeSpec, catalog: Catalog, problems: string[]): WorkflowNode | null {
  const id = String(spec.id ?? "").trim();
  if (!ID.test(id)) {
    problems.push(`Node id "${id}" must start with a letter and use letters, digits, - or _ (no dots).`);
    return null;
  }
  if (spec.key !== undefined && spec.key !== null && !KEY.test(String(spec.key))) problems.push(`${id}: key "${spec.key}" must start with a letter or _ and use letters, digits, _ or -.`);
  let functionId: string;
  const parameters: Record<string, WorkflowValue> = {};
  const fixed = isPlainObject(spec.inputs) ? (spec.inputs as Record<string, WorkflowValue | null>) : {};
  switch (spec.kind) {
    case "input": {
      const t = String(spec.type ?? (Array.isArray(spec.value) ? "list" : typeof spec.value === "number" ? "number" : typeof spec.value === "boolean" ? "boolean" : typeof spec.value === "string" ? "text" : "json"));
      if (!INPUT_BLOCK[t]) problems.push(`${id}: an input's type is number, text, list, json, csv or boolean (not ${t}).`);
      functionId = NATIVE + (INPUT_BLOCK[t] ?? "json_input");
      parameters[t === "csv" ? "text" : "value"] = (spec.value ?? null) as WorkflowValue;
      break;
    }
    case "output": {
      const t = String(spec.type ?? "visual");
      if (!OUTPUT_BLOCK[t]) problems.push(`${id}: an output's type is visual, table, chart, text, json or response (not ${t}).`);
      functionId = NATIVE + (OUTPUT_BLOCK[t] ?? "json_output");
      break;
    }
    case "trigger": {
      const t = String(spec.type ?? (spec.every ? "schedule" : "http"));
      if (!TRIGGER_BLOCK[t]) problems.push(`${id}: a trigger's type is http or schedule (not ${t}).`);
      functionId = NATIVE + (TRIGGER_BLOCK[t] ?? "http_trigger");
      if (t === "schedule") {
        parameters.every = String(spec.every ?? fixed.every ?? "1h");
        if (spec.enabled === false || fixed.enabled === false) parameters.enabled = false;
      } else {
        parameters.method = String(spec.method ?? fixed.method ?? "POST").toUpperCase();
        const p = String(spec.path ?? fixed.path ?? "/api/hello");
        parameters.path = p.startsWith("/") ? p : `/${p}`;
        if (spec.sample !== undefined || fixed.sample !== undefined) parameters.sample = (spec.sample ?? fixed.sample) as WorkflowValue;
      }
      break;
    }
    case "function": {
      const [mod, fn] = String(spec.function ?? "").split(".");
      if (!mod || !fn) {
        problems.push(`${id}: "function" must be module.function, e.g. pricing.total.`);
        return null;
      }
      functionId = `mod:${mod}::${fn}`;
      if (!catalog.has(functionId)) {
        const mine = [...catalog.values()].filter((d) => d.serviceId === `mod:${mod}`).map((d) => d.remoteName);
        problems.push(mine.length ? `${id}: ${mod} has no function ${fn}. It has: ${mine.join(", ")}.` : `${id}: module ${mod} isn't running or has no functions. Run check_module ${mod}.`);
      }
      break;
    }
    case "block": {
      const b = String(spec.block ?? "");
      functionId = NATIVE + b;
      if (!catalog.has(functionId)) problems.push(`${id}: there is no block "${b}". Call list_blocks for the list.`);
      break;
    }
    default:
      problems.push(`${id}: kind must be input, output, function, block or trigger.`);
      return null;
  }
  const def = catalog.get(functionId);
  for (const [k, v] of Object.entries(fixed)) {
    if (spec.kind === "trigger" && ["method", "path", "sample", "every", "enabled"].includes(k)) continue;
    const p = def?.parameters.find((x) => x.name === k);
    if (def && !p) {
      problems.push(`${id}: ${def.displayName} has no input "${k}" (it has ${def.parameters.filter((x) => !x.hidden).map((x) => x.name).join(", ") || "none"}).`);
      continue;
    }
    if (p?.hidden) {
      problems.push(`${id}: "${k}" is filled in by Polymuse when the workflow runs; don't set it.`);
      continue;
    }
    if (v === null) continue; // null in an update removes a fixed value
    parameters[k] = v as WorkflowValue;
  }
  const node: WorkflowNode = { id, functionId, position: { x: 0, y: 0 }, parameters, config: {} };
  if (spec.label) node.label = String(spec.label);
  if (spec.key && String(spec.key) !== id) node.key = String(spec.key);
  if (spec.disabled) node.config.disabled = true;
  return node;
}

/** The spec for an existing node: what get_workflow shows and update edits start from. */
export function nodeToSpec(n: WorkflowNode): NodeSpec {
  const base: Partial<NodeSpec> = { id: n.id, ...(n.label ? { label: n.label } : {}), ...(n.key ? { key: n.key } : {}), ...(n.config?.disabled ? { disabled: true } : {}) };
  const b = blockName(n.functionId);
  const params = { ...n.parameters };
  const inputs = (omit: string[] = []) => {
    const rest = Object.fromEntries(Object.entries(params).filter(([k]) => !omit.includes(k)));
    return Object.keys(rest).length ? { inputs: rest } : {};
  };
  if (!b) {
    const m = /^mod:([^:]+)::(.+)$/.exec(n.functionId);
    return { ...base, kind: "function", function: m ? `${m[1]}.${m[2]}` : n.functionId, ...inputs() } as NodeSpec;
  }
  const inputType = Object.entries(INPUT_BLOCK).find(([, v]) => v === b)?.[0];
  if (inputType) return { ...base, kind: "input", type: inputType, value: (b === "csv_input" ? params.text : params.value) ?? null } as NodeSpec;
  const outputType = Object.entries(OUTPUT_BLOCK).find(([k, v]) => v === b && k !== "image")?.[0];
  if (outputType) return { ...base, kind: "output", type: outputType, ...inputs() } as NodeSpec;
  if (b === "http_trigger")
    return { ...base, kind: "trigger", type: "http", method: String(params.method ?? "POST"), path: String(params.path ?? "/"), ...(params.sample !== undefined ? { sample: params.sample } : {}) } as NodeSpec;
  if (b === "schedule_trigger") return { ...base, kind: "trigger", type: "schedule", every: String(params.every ?? "1h"), ...(params.enabled === false ? { enabled: false } : {}) } as NodeSpec;
  return { ...base, kind: "block", block: b, ...inputs() } as NodeSpec;
}

/** "req.body.items" → { node: "req", path: ["body", "items"] }. */
function source(from: string): { node: string; path: string[] } {
  const [node, ...rest] = String(from ?? "").split(".");
  return { node, path: rest.filter(Boolean) };
}

/** Which parameter a bare `to: "node"` means: the only visible one, value for outputs, body for responses. */
function defaultParam(def: FunctionDefinition | undefined): string | null {
  if (!def) return null;
  const visible = def.parameters.filter((p) => !p.hidden);
  if (def.remoteName === "http_response") return "body";
  if (visible.length === 1) return visible[0].name;
  if (def.role === "output" && visible.some((p) => p.name === "value")) return "value";
  return null;
}

export function buildEdge(c: Connection, nodes: WorkflowNode[], catalog: Catalog, problems: string[], n: number): WorkflowEdge | null {
  const { node: from, path } = source(c.from);
  const [toNode, toParamRaw] = String(c.to ?? "").split(".");
  const src = nodes.find((x) => x.id === from);
  const target = nodes.find((x) => x.id === toNode);
  if (!src) problems.push(`Connection ${c.from} → ${c.to}: no node "${from}".`);
  if (!target) problems.push(`Connection ${c.from} → ${c.to}: no node "${toNode}".`);
  if (!src || !target) return null;
  const def = catalog.get(target.functionId);
  const toParam = toParamRaw ?? defaultParam(def);
  if (!toParam) {
    problems.push(`Connection ${c.from} → ${c.to}: say which input of ${toNode} to feed, e.g. ${toNode}.${def?.parameters.find((p) => !p.hidden)?.name ?? "value"}.`);
    return null;
  }
  const p = def?.parameters.find((x) => x.name === toParam);
  if (def && !p) {
    problems.push(`Connection ${c.from} → ${c.to}: ${toNode} (${def.displayName}) has no input "${toParam}"; it has ${def.parameters.filter((x) => !x.hidden).map((x) => x.name).join(", ") || "none"}.`);
    return null;
  }
  if (p?.hidden) {
    problems.push(`Connection ${c.from} → ${c.to}: "${toParam}" is filled in by Polymuse, not by a connection.`);
    return null;
  }
  return { id: `e${n}_${from}_${toNode}_${toParam}`.slice(0, 80), sourceNodeId: from, sourceOutput: "result", targetNodeId: toNode, targetParameter: toParam, ...(path.length ? { propertyPath: path } : {}) };
}

export function edgeToConnection(e: WorkflowEdge): Connection {
  return { from: [e.sourceNodeId, ...(e.propertyPath ?? [])].join("."), to: `${e.targetNodeId}.${e.targetParameter}` };
}

/** Lay out nodes that don't have a place yet: columns by depth, never on top of an existing node. */
export function layout(nodes: WorkflowNode[], edges: WorkflowEdge[], placed: Set<string>, catalog: Catalog) {
  const depth = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  for (let k = 0; k <= nodes.length; k++)
    for (const e of edges) depth.set(e.targetNodeId, Math.min(50, Math.max(depth.get(e.targetNodeId) ?? 0, (depth.get(e.sourceNodeId) ?? 0) + 1)));
  const tall = (n: WorkflowNode) => {
    const d = catalog.get(n.functionId);
    return d?.role === "output" && d.renderer !== "json" && d.renderer !== "text" ? 420 : 200;
  };
  const taken = nodes.filter((n) => placed.has(n.id)).map((n) => ({ x: n.position.x, y: n.position.y, h: tall(n) }));
  const free = (x: number, y: number, h: number) => !taken.some((t) => Math.abs(t.x - x) < 300 && y < t.y + t.h - 20 && t.y < y + h - 20);
  for (const n of nodes) {
    if (placed.has(n.id)) continue;
    // Next to what feeds it if that's already placed, else in its depth column.
    const feeders = edges.filter((e) => e.targetNodeId === n.id).map((e) => nodes.find((x) => x.id === e.sourceNodeId)).filter((x): x is WorkflowNode => !!x && placed.has(x.id));
    let x = feeders.length ? Math.max(...feeders.map((f) => f.position.x)) + 340 : (depth.get(n.id) ?? 0) * 340;
    let y = feeders.length ? feeders[0].position.y : 0;
    const h = tall(n);
    let guard = 0;
    while (!free(x, y, h) && guard++ < 200) y += 60;
    n.position = { x, y };
    taken.push({ x, y, h });
    placed.add(n.id);
  }
}

/** Check a document against the catalog: errors block saving; warnings are worth mentioning. */
export function check(doc: Pick<WorkflowDocument, "nodes" | "edges">, catalog: Catalog): { errors: string[]; warnings: string[] } {
  const report = validateWorkflow(doc, (id) => catalog.get(id));
  const label = (id?: string) => {
    const n = doc.nodes.find((x) => x.id === id);
    return n ? `${n.id}${n.label ? ` (${n.label})` : ""}` : (id ?? "");
  };
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const p of report.problems) {
    const line = p.nodeId ? `${label(p.nodeId)}: ${p.message}` : p.message;
    if (p.severity === "error" && BLOCKING.has(p.code)) errors.push(line);
    else if (p.severity !== "info") warnings.push(line);
  }
  const triggers = doc.nodes.filter((n) => catalog.get(n.functionId)?.category === "Triggers" && catalog.get(n.functionId)?.role === "input");
  if (triggers.length > 1)
    warnings.push(`This workflow has ${triggers.length} triggers (${triggers.map((t) => t.id).join(", ")}). Blocks not wired from the trigger that fired still run; give each route or schedule its own workflow (share logic with Call workflow).`);
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

/** One change in edit_workflow. */
export type Change =
  | { op: "add"; node: NodeSpec }
  | ({ op: "update"; id: string } & Partial<Omit<NodeSpec, "id">>)
  | { op: "remove"; id: string }
  | { op: "rename"; id: string; newId: string }
  | { op: "connect"; from: string; to: string }
  | { op: "disconnect"; to: string; from?: string }
  | { op: "describe"; description: string }
  | { op: "app"; app: WorkflowDocument["app"] | null };

/**
 * Apply changes to a copy of a document. Returns the new document, what happened (for the
 * model) and problems; nothing is applied when there are problems.
 */
export function applyChanges(doc: WorkflowDocument, changes: Change[], catalog: Catalog): { doc: WorkflowDocument; notes: string[]; problems: string[] } {
  const next: WorkflowDocument = JSON.parse(JSON.stringify(doc));
  const notes: string[] = [];
  const problems: string[] = [];
  const placed = new Set(next.nodes.map((n) => n.id));
  let edgeN = next.edges.length + 1;
  const find = (id: string) => next.nodes.find((n) => n.id === id);
  const io = (n: WorkflowNode) => {
    const d = catalog.get(n.functionId);
    return d?.role === "input" || d?.role === "output" || d?.category === "Triggers";
  };

  changes.forEach((c, i) => {
    const where = `Change ${i + 1} (${(c as { op?: string }).op ?? "?"})`;
    switch (c.op) {
      case "add": {
        if (!c.node || find(c.node.id)) {
          problems.push(`${where}: ${c.node ? `a node "${c.node.id}" already exists; use update` : "give the node to add"}.`);
          return;
        }
        const n = buildNode(c.node, catalog, problems);
        if (n) {
          next.nodes.push(n);
          notes.push(`added ${n.id}`);
        }
        return;
      }
      case "update": {
        const old = find(c.id);
        if (!old) {
          problems.push(`${where}: no node "${c.id}".`);
          return;
        }
        const spec = nodeToSpec(old);
        const { op: _op, id: _id, inputs, ...rest } = c;
        const merged: NodeSpec = { ...spec, ...(rest as Partial<NodeSpec>) };
        // Switching what a node is (function ↔ block) drops fixed inputs the new one wouldn't have.
        if (rest.kind && rest.kind !== spec.kind) merged.inputs = {};
        if (inputs) merged.inputs = { ...(merged.inputs ?? {}), ...inputs };
        for (const [k, v] of Object.entries(merged.inputs ?? {})) if (v === null) delete merged.inputs![k];
        if (rest.key === null) delete merged.key;
        if (rest.label === null) delete merged.label;
        if (rest.disabled === false) delete merged.disabled;
        const n = buildNode(merged, catalog, problems);
        if (!n) return;
        n.position = old.position;
        Object.assign(old, { ...n, label: n.label, key: n.key, config: { ...old.config, disabled: n.config.disabled } });
        if (!n.label) delete old.label;
        if (!n.key) delete old.key;
        if (!n.config.disabled) delete old.config.disabled;
        // Connections into inputs the node no longer has are dropped (and reported).
        const def = catalog.get(old.functionId);
        if (def) {
          const gone = next.edges.filter((e) => e.targetNodeId === old.id && !def.parameters.some((p) => p.name === e.targetParameter));
          if (gone.length) {
            next.edges = next.edges.filter((e) => !gone.includes(e));
            notes.push(`dropped ${gone.map((e) => `${edgeToConnection(e).from} → ${edgeToConnection(e).to}`).join(", ")} (${old.id} has no such input now)`);
          }
        }
        notes.push(`updated ${old.id}`);
        return;
      }
      case "remove": {
        if (!find(c.id)) {
          problems.push(`${where}: no node "${c.id}".`);
          return;
        }
        const cut = next.edges.filter((e) => e.sourceNodeId === c.id || e.targetNodeId === c.id).length;
        next.nodes = next.nodes.filter((n) => n.id !== c.id);
        next.edges = next.edges.filter((e) => e.sourceNodeId !== c.id && e.targetNodeId !== c.id);
        if (next.app?.inputs) next.app.inputs = next.app.inputs.filter((x) => x !== c.id);
        if (next.app?.outputs) next.app.outputs = next.app.outputs.filter((x) => x !== c.id);
        notes.push(`removed ${c.id}${cut ? ` and its ${cut} connection${cut === 1 ? "" : "s"}` : ""}`);
        return;
      }
      case "rename": {
        const n = find(c.id);
        if (!n || !ID.test(String(c.newId ?? "")) || find(c.newId)) {
          problems.push(`${where}: ${!n ? `no node "${c.id}"` : find(c.newId) ? `"${c.newId}" is taken` : `"${c.newId}" isn't a valid id`}.`);
          return;
        }
        // Apps call inputs and outputs by name: keep the old name so nothing breaks.
        if (io(n) && !n.key) n.key = c.id;
        n.id = c.newId;
        for (const e of next.edges) {
          if (e.sourceNodeId === c.id) e.sourceNodeId = c.newId;
          if (e.targetNodeId === c.id) e.targetNodeId = c.newId;
        }
        if (next.app?.inputs) next.app.inputs = next.app.inputs.map((x) => (x === c.id ? c.newId : x));
        if (next.app?.outputs) next.app.outputs = next.app.outputs.map((x) => (x === c.id ? c.newId : x));
        placed.add(c.newId);
        notes.push(`renamed ${c.id} to ${c.newId}${n.key === c.id ? ` (apps still call it ${c.id})` : ""}`);
        return;
      }
      case "connect": {
        const e = buildEdge({ from: c.from, to: c.to }, next.nodes, catalog, problems, edgeN++);
        if (!e) return;
        const replaced = next.edges.filter((x) => x.targetNodeId === e.targetNodeId && x.targetParameter === e.targetParameter);
        next.edges = next.edges.filter((x) => !replaced.includes(x));
        // A connection replaces a fixed value for the same input.
        const target = find(e.targetNodeId)!;
        if (target.parameters[e.targetParameter] !== undefined && catalog.get(target.functionId)?.role !== "input") delete target.parameters[e.targetParameter];
        next.edges.push(e);
        notes.push(`connected ${c.from} → ${e.targetNodeId}.${e.targetParameter}${replaced.length ? ` (replacing ${edgeToConnection(replaced[0]).from})` : ""}`);
        return;
      }
      case "disconnect": {
        const [toNode, toParam] = String(c.to ?? "").split(".");
        const from = c.from ? source(c.from) : null;
        const gone = next.edges.filter((e) => e.targetNodeId === toNode && (!toParam || e.targetParameter === toParam) && (!from || (e.sourceNodeId === from.node && (!from.path.length || (e.propertyPath ?? []).join(".") === from.path.join(".")))));
        if (!gone.length) {
          problems.push(`${where}: nothing is connected to ${c.to}${c.from ? ` from ${c.from}` : ""}.`);
          return;
        }
        next.edges = next.edges.filter((e) => !gone.includes(e));
        notes.push(`disconnected ${gone.map((e) => `${edgeToConnection(e).from} → ${edgeToConnection(e).to}`).join(", ")}`);
        return;
      }
      case "describe":
        next.description = String(c.description ?? "");
        notes.push("updated the description");
        return;
      case "app":
        if (c.app) next.app = c.app;
        else delete next.app;
        notes.push(c.app ? "updated the app screen" : "removed the app screen");
        return;
      default:
        problems.push(`${where}: op must be add, update, remove, rename, connect, disconnect, describe or app.`);
    }
  });
  layout(next.nodes, next.edges, placed, catalog);
  return { doc: next, notes, problems };
}
