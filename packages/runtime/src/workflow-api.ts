/**
 * Workflows as a back end. Every saved workflow in the open project is an endpoint:
 *   GET  /workflows              the contract of each workflow (inputs, outputs)
 *   POST /workflows/<name>/run   body { inputs: { <inputNodeId>: value } } → { ok, outputs, ... }
 * The server listens on 127.0.0.1 only and every request needs the per-launch token, so web
 * pages and other local programs can't trigger runs. Full-stack apps started by Polymuse get
 * POLYMUSE_API and POLYMUSE_TOKEN in their environment and call it from their server.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import type { ExecutionEvent, WorkflowDocument } from "@polymuse/core";
import { parseWorkflowDocument } from "@polymuse/core";
import { runHeadless } from "@polymuse/execution-host/src/runtime";
import type { GatewayManager } from "./gateways";
import type { ProjectLike } from "./project-like";

const NATIVE = "polymuse.native::";
const INPUT_TYPE: Record<string, string> = {
  number_input: "number",
  text_input: "text",
  array_input: "list",
  json_input: "json",
  csv_input: "csv text"
};
const isInput = (fid: string) => fid.startsWith(NATIVE) && fid.slice(NATIVE.length) in INPUT_TYPE;
const isOutput = (fid: string) => fid.startsWith(NATIVE) && fid.endsWith("_output");

export interface WorkflowContract {
  name: string;
  description: string;
  endpoint: string;
  inputs: { id: string; label: string; type: string; default: unknown }[];
  outputs: { id: string; label: string; type: string }[];
}

export interface WorkflowApiRun {
  ok: boolean;
  status: string;
  durationMs: number;
  outputs: Record<string, unknown>;
  errors: { node: string; message: string }[];
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
  }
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

export class WorkflowApi {
  readonly token = randomBytes(24).toString("hex");
  private server: http.Server | null = null;
  url = "";

  constructor(
    private deps: {
      project(): ProjectLike | null;
      gateways(): GatewayManager | null;
      /** Each run's log lines, for the IDE's run trace. */
      onEvent?(e: ExecutionEvent, workflow: string): void;
    }
  ) {}

  async start(): Promise<string> {
    if (this.server) return this.url;
    this.server = http.createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server!.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${(this.server.address() as { port: number }).port}`;
    return this.url;
  }

  close() {
    this.server?.close();
    this.server = null;
  }

  /** The env a full-stack app needs to call workflows. */
  env(): Record<string, string> {
    return this.url ? { POLYMUSE_API: this.url, POLYMUSE_TOKEN: this.token } : {};
  }

  private project(): ProjectLike {
    const p = this.deps.project();
    if (!p) throw new HttpError(503, "No project is open in Polymuse.");
    return p;
  }

  private load(name: string): WorkflowDocument {
    if (!/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(name)) throw new HttpError(400, `"${name}" is not a valid workflow name.`);
    const p = this.project();
    const file = p.resolve(`workflows/${name}.polymuse.json`);
    if (!existsSync(file)) throw new HttpError(404, `No workflow called ${name}.`, { workflows: this.names() });
    const parsed = parseWorkflowDocument(JSON.parse(readFileSync(file, "utf8")));
    if (!parsed.ok) throw new HttpError(500, `workflows/${name}.polymuse.json is not valid: ${parsed.issues[0]}`);
    return parsed.document;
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

  contract(name: string, doc = this.load(name)): WorkflowContract {
    const order = (ids: string[] | undefined, nodes: WorkflowDocument["nodes"]) =>
      ids?.length ? ids.map((id) => nodes.find((n) => n.id === id)).filter((n): n is WorkflowDocument["nodes"][number] => !!n) : [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const inputs = order(doc.app?.inputs, doc.nodes.filter((n) => isInput(n.functionId) && !n.config?.disabled));
    const outputs = order(doc.app?.outputs, doc.nodes.filter((n) => isOutput(n.functionId) && !n.config?.disabled));
    return {
      name,
      description: doc.description ?? "",
      endpoint: `POST /workflows/${name}/run`,
      inputs: inputs.map((n) => ({ id: n.id, label: n.label ?? n.id, type: INPUT_TYPE[n.functionId.slice(NATIVE.length)], default: n.parameters?.value ?? null })),
      outputs: outputs.map((n) => ({ id: n.id, label: n.label ?? n.id, type: n.functionId.slice(NATIVE.length).replace(/_output$/, "") }))
    };
  }

  contracts(): WorkflowContract[] {
    const out: WorkflowContract[] = [];
    for (const n of this.names()) {
      try {
        out.push(this.contract(n));
      } catch {
        /* skip invalid files */
      }
    }
    return out;
  }

  /** Run a workflow with some input values replaced. Inputs are keyed by input node id (or label). */
  async run(name: string, given: Record<string, unknown>): Promise<WorkflowApiRun> {
    const doc = this.load(name);
    const p = this.project();
    const c = this.contract(name, doc);
    const unknown: string[] = [];
    const values = new Map<string, unknown>();
    for (const [k, v] of Object.entries(given ?? {})) {
      const hit = c.inputs.find((i) => i.id === k) ?? c.inputs.find((i) => i.label.toLowerCase() === k.toLowerCase());
      if (!hit) unknown.push(k);
      else values.set(hit.id, v);
    }
    if (unknown.length) throw new HttpError(400, `Unknown input${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}.`, { inputs: c.inputs.map((i) => ({ id: i.id, type: i.type })) });
    for (const i of c.inputs) {
      if (!values.has(i.id)) continue;
      let v = values.get(i.id);
      if (i.type === "number") {
        v = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
        if (typeof v !== "number" || !Number.isFinite(v)) throw new HttpError(400, `Input ${i.id} must be a number.`);
      } else if (i.type === "list" && !Array.isArray(v)) throw new HttpError(400, `Input ${i.id} must be a list.`);
      else if ((i.type === "text" || i.type === "csv text") && typeof v !== "string") v = String(v);
      values.set(i.id, v);
    }
    const run: WorkflowDocument = {
      ...doc,
      nodes: doc.nodes.map((n) => (values.has(n.id) ? { ...n, parameters: { ...n.parameters, value: values.get(n.id) as never } } : n))
    };

    // Each module the workflow uses must be serving; start it if it's stopped.
    const gw = this.deps.gateways();
    const endpoints: Record<string, string> = {};
    for (const s of doc.services) {
      if (!s.id.startsWith("mod:")) continue;
      const mod = s.id.slice(4);
      const deadline = Date.now() + 90_000;
      let kicked = false;
      for (;;) {
        const st = gw?.list().find((x) => x.module === mod);
        if (!st) throw new HttpError(500, `The workflow uses module ${mod}, which isn't in the project.`);
        if (st.status === "running" && st.mcpUrl) {
          endpoints[s.id] = st.mcpUrl;
          break;
        }
        if (st.status === "failed") throw new HttpError(503, `Module ${mod} failed to start: ${st.error ?? "see its Gateway output in Polymuse"}.`);
        if (st.status === "stopped" && !kicked) {
          kicked = true;
          await gw!.start(mod).catch(() => {});
        }
        if (Date.now() > deadline) throw new HttpError(503, `Module ${mod} is still starting. Try again in a moment.`);
        await new Promise((r) => setTimeout(r, 400));
      }
    }

    const errors: { node: string; message: string }[] = [];
    const summary = await runHeadless(run, {
      baseDir: p.root,
      endpoints,
      onEvent: (e) => {
        this.deps.onEvent?.(e, name);
        if (e.type === "log" && e.level === "error") errors.push({ node: e.nodeId ?? "", message: e.message });
      }
    });
    const outputs: Record<string, unknown> = {};
    for (const o of c.outputs) {
      const r = summary.results.find((x) => x.nodeId === o.id);
      if (r?.status === "success") outputs[o.id] = decode(r.output);
    }
    for (const r of summary.results)
      if (r.status === "failed" && r.error && !errors.some((e) => e.node === r.nodeId)) errors.push({ node: r.nodeId, message: r.error.message });
    return { ok: summary.status === "success", status: summary.status, durationMs: summary.durationMs, outputs, errors: errors.slice(0, 20) };
  }

  private authorized(req: http.IncomingMessage) {
    const got = Buffer.from(String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
    const want = Buffer.from(this.token);
    return got.length === want.length && timingSafeEqual(got, want);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    try {
      if (!this.authorized(req)) throw new HttpError(401, "Missing or wrong token. Apps get it as POLYMUSE_TOKEN when Polymuse runs them.");
      const url = new URL(req.url ?? "/", "http://x");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      if (req.method === "GET" && parts.length === 1 && parts[0] === "workflows") return send(200, this.contracts());
      if (req.method === "GET" && parts.length === 2 && parts[0] === "workflows") return send(200, this.contract(parts[1]));
      if (req.method === "POST" && parts.length === 3 && parts[0] === "workflows" && parts[2] === "run") {
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 5_000_000) throw new HttpError(413, "The request body is larger than 5 MB.");
        }
        let body: { inputs?: Record<string, unknown> } = {};
        try {
          body = raw.trim() ? JSON.parse(raw) : {};
        } catch {
          throw new HttpError(400, "The body must be JSON: { \"inputs\": { ... } }.");
        }
        const inputs = body && typeof body === "object" && body.inputs && typeof body.inputs === "object" ? body.inputs : {};
        const r = await this.run(parts[1], inputs);
        return send(r.ok ? 200 : 422, r);
      }
      throw new HttpError(404, "Use GET /workflows or POST /workflows/<name>/run.");
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.message, ...e.extra });
      send(500, { error: e instanceof Error ? e.message : String(e) });
    }
  }
}

export const workflowFileName = (rel: string) => path.basename(rel).replace(/\.polymuse\.json$/, "");
