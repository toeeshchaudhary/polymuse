/**
 * Runs the open project's workflows outside the canvas: for the workflow API (apps), HTTP-route
 * blocks, schedules, nested "Call workflow" / "For each" blocks, Muse and the CLI. One place
 * resolves module endpoints, wires the project system (database, secrets, HTTP), keeps a
 * short history of runs (so the editor can show any of them on the canvas) and computes each
 * workflow's contract: the stable names apps use for its inputs, outputs and routes.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { ExecutionEvent, NodeExecutionResult, RunSummary, WorkflowDocument, WorkflowNode, WorkflowValue } from "@polymuse/core";
import { createId, parseWorkflowDocument } from "@polymuse/core";
import { parseEvery } from "@polymuse/integrations";
import { runHeadless } from "@polymuse/execution-host/src/runtime";
import type { GatewayManager } from "./gateways";
import type { ProjectLike } from "./project-like";
import type { ProjectSystem } from "./system";

export const NATIVE = "polymuse.native::";
const INPUT_TYPE: Record<string, string> = {
  number_input: "number",
  text_input: "text",
  array_input: "list",
  json_input: "json",
  csv_input: "csv text",
  boolean_input: "boolean"
};
const TRIGGERS: Record<string, string> = { http_trigger: "request", schedule_trigger: "event" };
const blockOf = (n: WorkflowNode) => (n.functionId.startsWith(NATIVE) ? n.functionId.slice(NATIVE.length) : null);
const isInput = (n: WorkflowNode) => (blockOf(n) ?? "") in INPUT_TYPE;
const isOutput = (n: WorkflowNode) => (blockOf(n) ?? "").endsWith("_output");
const isTrigger = (n: WorkflowNode) => (blockOf(n) ?? "") in TRIGGERS;
/** The name apps and the API use for a block: its key, else its id. */
export const keyOf = (n: WorkflowNode) => n.key ?? n.id;

export interface WorkflowContract {
  name: string;
  description: string;
  endpoint: string;
  inputs: { id: string; node: string; label: string; type: string; default: unknown }[];
  outputs: { id: string; node: string; label: string; type: string }[];
  routes: { method: string; path: string; node: string }[];
  schedules: { every: string; node: string; enabled: boolean }[];
  /** Only inputs, outputs and triggers: no function, data, logic or web block does any work. */
  trivial: boolean;
}

export interface WorkflowApiRun {
  ok: boolean;
  status: string;
  durationMs: number;
  outputs: Record<string, unknown>;
  errors: { node: string; message: string }[];
}

export type RunSource = "api" | "route" | "schedule" | "muse" | "call" | "cli";

/** One finished run, kept so the editor can lay its values over the canvas. */
export interface RunRecord {
  id: string;
  workflow: string;
  source: RunSource;
  at: string;
  status: string;
  durationMs: number;
  /** e.g. "POST /api/orders" or "every 5m". */
  trigger?: string;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  errors: { node: string; message: string }[];
  /** Every node's result, secrets hidden, large values trimmed. */
  results: NodeExecutionResult[];
}

export interface RunOptions {
  source: RunSource;
  depth?: number;
  signal?: AbortSignal;
  /** The trigger block that started the run and what it received. Other triggers in the workflow stay quiet. */
  trigger?: { node: string; value: WorkflowValue; label: string };
}

export interface RunResult extends WorkflowApiRun {
  record: RunRecord;
  /** What an HTTP response block produced, if the workflow has one that ran. */
  response?: { status: number; headers: Record<string, string>; body: WorkflowValue };
  summary: RunSummary;
}

export interface RouteResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export class RunError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

/** Match "/api/orders/42" against "/api/orders/:id" → { id: "42" }. */
export function matchPath(pattern: string, actual: string): Record<string, string> | null {
  const p = pattern.split("/").filter(Boolean);
  const a = actual.split("/").filter(Boolean);
  if (p.length !== a.length && !(p.at(-1) === "*" && a.length >= p.length - 1)) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i] === "*") {
      params.rest = a.slice(i).join("/");
      return params;
    }
    if (p[i].startsWith(":")) params[p[i].slice(1)] = decodeURIComponent(a[i]);
    else if (p[i].toLowerCase() !== (a[i] ?? "").toLowerCase()) return null;
  }
  return params;
}

const SECRET_MASK = "••••••";
const MAX_RECORDS = 60;

/** Hide secret values and keep records small enough to send to the editor. */
function scrub<T>(value: T, secrets: Set<string>): T {
  let text = JSON.stringify(value ?? null);
  for (const s of secrets) text = text.split(JSON.stringify(s).slice(1, -1)).join(SECRET_MASK);
  const out = JSON.parse(text) as T;
  return out;
}

function trimValue(v: unknown, budget = 200_000): unknown {
  const s = JSON.stringify(v ?? null);
  return s.length <= budget ? v : `[${Math.round(s.length / 1024)} KB value, trimmed]`;
}

export class WorkflowRunner {
  private records: RunRecord[] = [];
  private timers = new Map<string, ReturnType<typeof setInterval>>();
  private busy = new Set<string>();

  constructor(
    private deps: {
      project(): ProjectLike | null;
      gateways(): GatewayManager | null;
      system(): ProjectSystem | null;
      /** Each run's log lines. */
      onEvent?(e: ExecutionEvent, workflow: string): void;
      /** Each finished run (not nested calls). */
      onRun?(record: RunRecord): void;
    }
  ) {}

  private project(): ProjectLike {
    const p = this.deps.project();
    if (!p) throw new RunError(503, "No project is open in Polymuse.");
    return p;
  }

  names(): string[] {
    const p = this.deps.project();
    const dir = p ? p.resolve("workflows") : null;
    if (!dir || !existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith(".polymuse.json"))
      .map((f) => f.slice(0, -".polymuse.json".length))
      .sort();
  }

  load(name: string): WorkflowDocument {
    if (!/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(name)) throw new RunError(400, `"${name}" is not a valid workflow name.`);
    const file = this.project().resolve(`workflows/${name}.polymuse.json`);
    if (!existsSync(file)) throw new RunError(404, `No workflow called ${name}.`, { workflows: this.names() });
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      throw new RunError(500, `workflows/${name}.polymuse.json is not valid JSON: ${e instanceof Error ? e.message : e}`);
    }
    const parsed = parseWorkflowDocument(raw);
    if (!parsed.ok) throw new RunError(500, `workflows/${name}.polymuse.json is not valid: ${parsed.issues[0]}`);
    return parsed.document;
  }

  contract(name: string, doc = this.load(name)): WorkflowContract {
    const byPos = (a: WorkflowNode, b: WorkflowNode) => a.position.y - b.position.y || a.position.x - b.position.x;
    // The app view's lists set the order (what its form shows first); the API still has every input and output.
    const order = (ids: string[] | undefined, nodes: WorkflowNode[]) => {
      const listed = (ids ?? []).map((id) => nodes.find((n) => n.id === id)).filter((n): n is WorkflowNode => !!n);
      return [...listed, ...[...nodes].sort(byPos).filter((n) => !listed.includes(n))];
    };
    const live = doc.nodes.filter((n) => !n.config?.disabled);
    const inputs = order(doc.app?.inputs, live.filter(isInput));
    const outputs = order(doc.app?.outputs, live.filter(isOutput));
    const quiet = new Set(["secret", "http_response"]);
    return {
      name,
      description: doc.description ?? "",
      endpoint: `POST /workflows/${name}/run`,
      inputs: inputs.map((n) => ({ id: keyOf(n), node: n.id, label: n.label ?? keyOf(n), type: INPUT_TYPE[blockOf(n)!], default: n.parameters?.value ?? null })),
      outputs: outputs.map((n) => ({ id: keyOf(n), node: n.id, label: n.label ?? keyOf(n), type: blockOf(n)!.replace(/_output$/, "") })),
      routes: live
        .filter((n) => blockOf(n) === "http_trigger")
        .map((n) => ({ method: String(n.parameters.method ?? "POST").toUpperCase(), path: normalizeRoute(String(n.parameters.path ?? "/")), node: n.id })),
      schedules: live
        .filter((n) => blockOf(n) === "schedule_trigger")
        .map((n) => ({ every: String(n.parameters.every ?? "1h"), node: n.id, enabled: n.parameters.enabled !== false })),
      trivial: !live.some((n) => !isInput(n) && !isOutput(n) && !isTrigger(n) && !quiet.has(blockOf(n) ?? ""))
    };
  }

  contracts(): WorkflowContract[] {
    const out: WorkflowContract[] = [];
    for (const n of this.names()) {
      try {
        out.push(this.contract(n));
      } catch {
        /* an invalid file is reported where it is opened */
      }
    }
    return out;
  }

  /** Every HTTP route the project's workflows serve. Two workflows claiming one route is reported. */
  routes(): { workflow: string; method: string; path: string; node: string }[] {
    return this.contracts().flatMap((c) => c.routes.map((r) => ({ workflow: c.name, ...r })));
  }

  routeConflicts(): string[] {
    const seen = new Map<string, string>();
    const out: string[] = [];
    for (const r of this.routes()) {
      const k = `${r.method} ${r.path.replace(/:[^/]+/g, ":")}`;
      const prev = seen.get(k);
      if (prev && prev !== r.workflow) out.push(`${r.method} ${r.path} is served by both ${prev} and ${r.workflow}.`);
      else seen.set(k, r.workflow);
    }
    return out;
  }

  recentRuns(workflow?: string): RunRecord[] {
    return this.records.filter((r) => !workflow || r.workflow === workflow);
  }

  getRun(id: string): RunRecord | undefined {
    return this.records.find((r) => r.id === id);
  }

  /** Run a workflow. Inputs are keyed by input name (key), node id or label. */
  async run(name: string, given: Record<string, unknown>, opts: RunOptions): Promise<RunResult> {
    const doc = this.load(name);
    const p = this.project();
    const c = this.contract(name, doc);
    const unknown: string[] = [];
    const values = new Map<string, unknown>();
    for (const [k, v] of Object.entries(given ?? {})) {
      const hit = c.inputs.find((i) => i.id === k) ?? c.inputs.find((i) => i.node === k) ?? c.inputs.find((i) => i.label.toLowerCase() === k.toLowerCase());
      if (!hit) unknown.push(k);
      else values.set(hit.node, coerce(hit, v));
    }
    if (unknown.length)
      throw new RunError(400, `${name} has no input${unknown.length > 1 ? "s" : ""} ${unknown.join(", ")}. Its inputs: ${c.inputs.map((i) => `${i.id} (${i.type})`).join(", ") || "none"}.`, {
        inputs: c.inputs.map((i) => ({ id: i.id, type: i.type }))
      });

    const run: WorkflowDocument = {
      ...doc,
      nodes: doc.nodes.map((n) => {
        if (values.has(n.id)) return { ...n, parameters: { ...n.parameters, value: values.get(n.id) as never } };
        const block = blockOf(n);
        if (block && block in TRIGGERS) {
          // The trigger that fired gets what it received; the others stay quiet so their branches skip.
          if (opts.trigger?.node === n.id) return { ...n, parameters: { ...n.parameters, [TRIGGERS[block]]: opts.trigger.value } };
          // Run by hand (Muse, the API, the CLI, another workflow): a scheduled job runs now, as if its
          // time had come. HTTP routes stay quiet; they run when a request arrives (or test_route).
          if (!opts.trigger && block === "schedule_trigger") return { ...n, parameters: { ...n.parameters, event: { firedAt: new Date().toISOString(), manual: true } } };
          return { ...n, parameters: { ...n.parameters, [TRIGGERS[block]]: { inactive: true } } };
        }
        return n;
      })
    };

    const endpoints = await this.endpoints(doc);
    const system = this.deps.system();
    const depth = opts.depth ?? 0;
    const errors: { node: string; message: string }[] = [];
    const summary = await runHeadless(run, {
      baseDir: p.root,
      endpoints,
      system: system?.bridge(depth),
      signal: opts.signal,
      onEvent: (e) => {
        if (depth === 0) this.deps.onEvent?.(e, name);
        if (e.type === "log" && e.level === "error") errors.push({ node: e.nodeId ?? "", message: e.message });
      }
    });

    const outputs: Record<string, unknown> = {};
    for (const o of c.outputs) {
      const r = summary.results.find((x) => x.nodeId === o.node);
      if (r?.status === "success") outputs[o.id] = decode(r.output);
    }
    for (const r of summary.results)
      if (r.status === "failed" && r.error && !errors.some((e) => e.node === r.nodeId)) errors.push({ node: r.nodeId, message: r.error.message });

    // The response: the first HTTP response block that ran (one per branch is the usual shape).
    const responseNode = doc.nodes
      .filter((n) => blockOf(n) === "http_response")
      .map((n) => summary.results.find((r) => r.nodeId === n.id))
      .find((r) => r?.status === "success");
    const response = responseNode ? (responseNode.output as RunResult["response"]) : undefined;

    const secrets = system?.secretValues ?? new Set<string>();
    const secretNodes = new Set(doc.nodes.filter((n) => blockOf(n) === "secret").map((n) => n.id));
    const record: RunRecord = scrub(
      {
        id: summary.runId || createId("run"),
        workflow: name,
        source: opts.source,
        at: new Date().toISOString(),
        status: summary.status,
        durationMs: summary.durationMs,
        trigger: opts.trigger?.label,
        inputs: Object.fromEntries([...values].map(([k, v]) => [c.inputs.find((i) => i.node === k)?.id ?? k, trimValue(v)])),
        outputs: Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, trimValue(v)])),
        errors: errors.slice(0, 20),
        results: summary.results.map((r) => ({
          ...r,
          raw: undefined,
          output: secretNodes.has(r.nodeId) && r.output !== undefined ? SECRET_MASK : (trimValue(r.output) as WorkflowValue),
          resolvedInputs: r.resolvedInputs && (Object.fromEntries(Object.entries(r.resolvedInputs).map(([k, v]) => [k, trimValue(v, 50_000)])) as Record<string, WorkflowValue>)
        }))
      },
      secrets
    );
    if (depth === 0) {
      this.records.unshift(record);
      this.records.length = Math.min(this.records.length, MAX_RECORDS);
      this.deps.onRun?.(record);
    }
    return { ok: summary.status === "success", status: summary.status, durationMs: summary.durationMs, outputs, errors: record.errors, record, response, summary };
  }

  /** For Call workflow / For each: a run's outputs as one value (the only output, or all of them by name). */
  async callForValue(name: string, inputs: Record<string, WorkflowValue>, depth: number, signal?: AbortSignal): Promise<WorkflowValue> {
    const r = await this.run(name, inputs, { source: "call", depth, signal });
    if (r.response && !Object.keys(r.outputs).length) return r.response.body;
    if (!r.ok && r.status !== "partial") throw new Error(`${name} failed: ${r.errors[0]?.message ?? r.status}`);
    const keys = Object.keys(r.outputs);
    return (keys.length === 1 ? r.outputs[keys[0]] : r.outputs) as WorkflowValue;
  }

  /** Serve an HTTP request with the workflow whose HTTP-route block matches it. */
  async handleRoute(req: { method: string; path: string; query?: Record<string, string>; body?: unknown; headers?: Record<string, string> }): Promise<RouteResponse> {
    const method = req.method.toUpperCase();
    const pathname = normalizeRoute(req.path);
    const candidates = this.routes()
      .map((r) => ({ r, params: r.method === method || r.method === "ANY" ? matchPath(r.path, pathname) : null }))
      .filter((x): x is { r: ReturnType<WorkflowRunner["routes"]>[number]; params: Record<string, string> } => !!x.params)
      // Most specific first: fewer :params and no wildcard.
      .sort((a, b) => Object.keys(a.params).length - Object.keys(b.params).length);
    const hit = candidates[0];
    if (!hit) {
      const sameAnyMethod = this.routes().filter((r) => matchPath(r.path, pathname));
      if (sameAnyMethod.length)
        return { status: 405, headers: {}, body: { error: `${pathname} takes ${sameAnyMethod.map((r) => r.method).join(", ")}, not ${method}.` } };
      return { status: 404, headers: {}, body: { error: `No workflow handles ${method} ${pathname}.`, routes: this.routes().map((r) => `${r.method} ${r.path}`) } };
    }
    const keep = ["content-type", "accept", "user-agent", "authorization", "cookie", "x-forwarded-for"];
    const headers = Object.fromEntries(Object.entries(req.headers ?? {}).filter(([k]) => keep.includes(k.toLowerCase()) || k.toLowerCase().startsWith("x-")));
    const request = { method, path: pathname, params: hit.params, query: req.query ?? {}, body: (req.body ?? null) as WorkflowValue, headers };
    let r: RunResult;
    try {
      r = await this.run(hit.r.workflow, {}, { source: "route", trigger: { node: hit.r.node, value: request as WorkflowValue, label: `${method} ${pathname}` } });
    } catch (e) {
      if (e instanceof RunError) return { status: e.status, headers: {}, body: { error: e.message, ...e.extra } };
      throw e;
    }
    if (r.response) return { status: r.response.status, headers: r.response.headers ?? {}, body: r.response.body };
    if (r.ok || (r.status === "partial" && !r.errors.length)) return { status: 200, headers: {}, body: r.outputs };
    return { status: 500, headers: {}, body: { error: r.errors[0]?.message ?? `${hit.r.workflow} ${r.status}`, workflow: hit.r.workflow, errors: r.errors, run: r.record.id } };
  }

  /** Start (or re-sync) timers for every enabled Schedule block. Call again after workflows change. */
  refreshSchedules(): string[] {
    const want = new Map<string, { workflow: string; node: string; every: string; ms: number }>();
    const problems: string[] = [];
    for (const c of this.contracts())
      for (const s of c.schedules) {
        if (!s.enabled) continue;
        try {
          want.set(`${c.name}:${s.node}:${s.every}`, { workflow: c.name, node: s.node, every: s.every, ms: parseEvery(s.every) });
        } catch (e) {
          problems.push(`${c.name}: ${e instanceof Error ? e.message : e}`);
        }
      }
    for (const [k, t] of this.timers)
      if (!want.has(k)) {
        clearInterval(t);
        this.timers.delete(k);
      }
    for (const [k, s] of want) {
      if (this.timers.has(k)) continue;
      const fire = async () => {
        if (this.busy.has(k)) return; // the last run is still going
        this.busy.add(k);
        try {
          await this.run(s.workflow, {}, { source: "schedule", trigger: { node: s.node, value: { firedAt: new Date().toISOString() }, label: `every ${s.every}` } });
        } catch (e) {
          this.deps.onEvent?.({ type: "log", runId: "-", at: new Date().toISOString(), level: "error", message: `schedule ${s.workflow}: ${e instanceof Error ? e.message : e}` }, s.workflow);
        } finally {
          this.busy.delete(k);
        }
      };
      this.timers.set(k, setInterval(() => void fire(), s.ms));
    }
    return problems;
  }

  stopSchedules() {
    for (const t of this.timers.values()) clearInterval(t);
    this.timers.clear();
  }

  activeSchedules(): string[] {
    return [...this.timers.keys()];
  }

  /** Each module the workflow uses must be serving; start it if it's stopped. */
  private async endpoints(doc: WorkflowDocument): Promise<Record<string, string>> {
    const gw = this.deps.gateways();
    const endpoints: Record<string, string> = {};
    for (const s of doc.services) {
      if (!s.id.startsWith("mod:")) continue;
      // Only modules a node actually uses.
      if (!doc.nodes.some((n) => n.functionId.startsWith(`${s.id}::`))) continue;
      const mod = s.id.slice(4);
      const deadline = Date.now() + 90_000;
      let kicked = false;
      for (;;) {
        const st = gw?.list().find((x) => x.module === mod);
        if (!st) throw new RunError(500, `The workflow uses module ${mod}, which isn't in the project.`);
        if (st.status === "running" && st.mcpUrl) {
          endpoints[s.id] = st.mcpUrl;
          break;
        }
        if (st.status === "failed") throw new RunError(503, `Module ${mod} failed to start: ${st.error ?? "see its Gateway output in Polymuse"}.`);
        if (st.status === "stopped" && !kicked) {
          kicked = true;
          await gw!.start(mod).catch(() => {});
        }
        if (Date.now() > deadline) throw new RunError(503, `Module ${mod} is still starting. Try again in a moment.`);
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    return endpoints;
  }
}

/** "/api/orders/" → "/api/orders"; always one leading slash. */
export function normalizeRoute(p: string): string {
  const s = `/${p.trim().replace(/^\/+/, "").replace(/\/+$/, "")}`;
  return s === "/" ? "/" : s;
}

/** Collections cross MCP as JSON text: give API callers real values. */
function decode(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!(t.startsWith("{") || t.startsWith("["))) return v;
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
}

/** API callers send JSON; make values fit the input block's type. */
function coerce(input: WorkflowContract["inputs"][number], v: unknown): unknown {
  switch (input.type) {
    case "number": {
      const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
      if (typeof n !== "number" || !Number.isFinite(n)) throw new RunError(400, `Input ${input.id} must be a number.`);
      return n;
    }
    case "boolean":
      if (typeof v === "boolean") return v;
      if (v === "true" || v === 1 || v === "1") return true;
      if (v === "false" || v === 0 || v === "0") return false;
      throw new RunError(400, `Input ${input.id} must be true or false.`);
    case "list":
      if (!Array.isArray(v)) throw new RunError(400, `Input ${input.id} must be a list.`);
      return v;
    case "text":
    case "csv text":
      return typeof v === "string" ? v : String(v);
    default:
      return v;
  }
}
