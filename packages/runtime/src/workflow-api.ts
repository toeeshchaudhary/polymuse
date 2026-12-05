/**
 * Workflows as a back end, over HTTP. Every saved workflow is an endpoint and every HTTP-route
 * block is a route:
 *   GET  /workflows              each workflow's contract (inputs, outputs, routes)
 *   GET  /workflows/<name>       one contract
 *   POST /workflows/<name>/run   body { inputs: { <inputName>: value } } → { ok, outputs, ... }
 *   GET  /routes                 the routes HTTP-route blocks serve
 *   ANY  /routes/<path>          serve <path> with the workflow whose route matches
 * The server listens on 127.0.0.1 only and every request needs the per-launch token, so web
 * pages and other local programs can't trigger runs. Apps get POLYMUSE_API and POLYMUSE_TOKEN
 * (or read .polymuse/serve.json) and forward their /api requests here.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { RunError, type WorkflowRunner } from "./runner";


const MAX_BODY = 5_000_000;

export class WorkflowApi {
  readonly token: string;
  private server: http.Server | null = null;
  url = "";

  constructor(
    private deps: {
      runner(): WorkflowRunner | null;
      /** Fixed port (polymuse serve); default any free port. */
      port?: number;
      token?: string;
    }
  ) {
    this.token = deps.token ?? randomBytes(24).toString("hex");
  }

  async start(): Promise<string> {
    if (this.server) return this.url;
    this.server = http.createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(this.deps.port ?? 0, "127.0.0.1", () => resolve());
    });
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

  private runner(): WorkflowRunner {
    const r = this.deps.runner();
    if (!r) throw new RunError(503, "No project is open in Polymuse.");
    return r;
  }

  names(): string[] {
    return this.deps.runner()?.names() ?? [];
  }

  contracts() {
    return this.deps.runner()?.contracts() ?? [];
  }

  private authorized(req: http.IncomingMessage) {
    const got = Buffer.from(String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
    const want = Buffer.from(this.token);
    return got.length === want.length && timingSafeEqual(got, want);
  }

  private async body(req: http.IncomingMessage): Promise<string> {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) throw new RunError(413, "The request body is larger than 5 MB.");
    }
    return raw;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      const isText = typeof body === "string" && Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(isText ? body : JSON.stringify(body ?? null));
    };
    try {
      if (!this.authorized(req)) throw new RunError(401, "Missing or wrong token. Apps get it as POLYMUSE_TOKEN (or from .polymuse/serve.json) when Polymuse or `polymuse serve` runs.");
      const url = new URL(req.url ?? "/", "http://x");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const runner = this.runner();
      if (parts[0] === "routes") {
        if (req.method === "GET" && parts.length === 1) return send(200, runner.routes());
        const raw = await this.body(req);
        const type = String(req.headers["content-type"] ?? "");
        let body: unknown = raw;
        if (!raw.trim()) body = null;
        else if (/json/i.test(type) || /^\s*[[{]/.test(raw)) {
          try {
            body = JSON.parse(raw);
          } catch {
            throw new RunError(400, "The request body isn't valid JSON.");
          }
        } else if (/x-www-form-urlencoded/i.test(type)) body = Object.fromEntries(new URLSearchParams(raw));
        const r = await runner.handleRoute({
          method: req.method ?? "GET",
          path: "/" + url.pathname.split("/").slice(2).join("/"),
          query: Object.fromEntries(url.searchParams),
          body,
          headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v ?? "")]))
        });
        return send(r.status, r.body, r.headers);
      }
      if (req.method === "GET" && parts.length === 1 && parts[0] === "workflows") return send(200, runner.contracts());
      if (req.method === "GET" && parts.length === 2 && parts[0] === "workflows") return send(200, runner.contract(parts[1]));
      if (req.method === "POST" && parts.length === 3 && parts[0] === "workflows" && parts[2] === "run") {
        const raw = await this.body(req);
        let body: { inputs?: Record<string, unknown> } = {};
        try {
          body = raw.trim() ? JSON.parse(raw) : {};
        } catch {
          throw new RunError(400, 'The body must be JSON: { "inputs": { ... } }.');
        }
        const inputs = body && typeof body === "object" && body.inputs && typeof body.inputs === "object" ? body.inputs : {};
        const r = await runner.run(parts[1], inputs, { source: "api" });
        return send(r.ok ? 200 : 422, { ok: r.ok, status: r.status, durationMs: r.durationMs, outputs: r.outputs, errors: r.errors, run: r.record.id });
      }
      throw new RunError(404, "Use GET /workflows, POST /workflows/<name>/run or /routes/<path>.");
    } catch (e) {
      if (e instanceof RunError) return send(e.status, { error: e.message, ...e.extra });
      send(500, { error: e instanceof Error ? e.message : String(e) });
    }
  }
}

export const workflowFileName = (rel: string) => path.basename(rel).replace(/\.polymuse\.json$/, "");
