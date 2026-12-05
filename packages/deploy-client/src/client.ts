/** HTTP + SSE client for a `polymuse-deploy` server. No Electron, no DOM. */
import type {
  DeployError,
  DeployErrorCode,
  DeployEvent,
  DeployOptions,
  DeployResult,
  Deployment,
  ServerInfo,
  DeployTarget
} from "./types";
import type { PackedBundle } from "./bundle";

export class DeployClientError extends Error {
  constructor(
    readonly code: DeployErrorCode,
    message: string,
    readonly status = 0,
    readonly detail?: DeployError
  ) {
    super(message);
  }
}

export interface ClientOptions {
  /** e.g. http://localhost:8787 (no trailing slash needed). */
  url: string;
  token: string;
  /** Requests time out after this; event streams don't. */
  timeoutMs?: number;
}

const normalize = (url: string) => url.trim().replace(/\/+$/, "");

export class DeployClient {
  readonly url: string;
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor(opts: ClientOptions) {
    this.url = normalize(opts.url);
    this.token = opts.token;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { authorization: `Bearer ${this.token}`, "user-agent": "polymuse-deploy-client", ...extra };
  }

  private async fetch(pathname: string, init: RequestInit = {}, timeout = this.timeoutMs): Promise<Response> {
    let res: Response;
    try {
      const signal = init.signal ?? (timeout > 0 ? AbortSignal.timeout(timeout) : undefined);
      res = await fetch(`${this.url}/v1${pathname}`, {
        ...init,
        headers: this.headers(init.headers as Record<string, string> | undefined),
        ...(signal ? { signal } : {})
      });
    } catch (e) {
      const reason = e instanceof Error ? (e.name === "TimeoutError" ? "timed out" : e.message) : String(e);
      throw new DeployClientError("unreachable", `Can't reach ${this.url}: ${reason}`);
    }
    if (!res.ok) throw await this.toError(res);
    return res;
  }

  private async toError(res: Response): Promise<DeployClientError> {
    let body: { error?: string; code?: DeployErrorCode; detail?: DeployError } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      /* not JSON */
    }
    const code: DeployErrorCode = body.code ?? (res.status === 401 || res.status === 403 ? "unauthorized" : res.status === 404 ? "not_found" : "internal");
    const message =
      body.error ??
      (code === "unauthorized"
        ? "The deploy server rejected the token. Check it in Settings."
        : code === "not_found"
          ? "The deploy server has no such app."
          : `The deploy server answered ${res.status}.`);
    return new DeployClientError(code, message, res.status, body.detail);
  }

  private async json<T>(pathname: string, init?: RequestInit, timeout?: number): Promise<T> {
    const res = await this.fetch(pathname, init, timeout);
    return (await res.json()) as T;
  }

  /** Unauthenticated liveness + what the container can build. */
  async health(): Promise<ServerInfo> {
    let res: Response;
    try {
      res = await fetch(`${this.url}/v1/health`, { signal: AbortSignal.timeout(8000) });
    } catch (e) {
      throw new DeployClientError("unreachable", `Can't reach ${this.url}: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!res.ok) throw await this.toError(res);
    return (await res.json()) as ServerInfo;
  }

  apps(): Promise<Deployment[]> {
    return this.json<{ apps: Deployment[] }>("/apps").then((r) => r.apps);
  }

  app(slug: string): Promise<Deployment> {
    return this.json<{ app: Deployment }>(`/apps/${encodeURIComponent(slug)}`).then((r) => r.app);
  }

  /** Upload a packed bundle and start the build. Resolves as soon as the server accepts it. */
  async deploy(bundle: PackedBundle, opts: DeployOptions = {}): Promise<DeployResult> {
    const form = new FormData();
    form.set("manifest", JSON.stringify({ ...bundle.manifest, env: { ...bundle.manifest.env, ...opts.env } }));
    form.set("bundle", new Blob([new Uint8Array(bundle.buffer)], { type: "application/gzip" }), `${bundle.manifest.project}.tar.gz`);
    if (opts.force) form.set("force", "1");
    if (opts.name) form.set("name", opts.name);
    const res = await this.fetch("/deploy", { method: "POST", body: form }, 180_000);
    return (await res.json()) as DeployResult;
  }

  /** Follow a deployment's phases until it is live or failed. */
  async events(slug: string, cb: (e: DeployEvent) => void, signal?: AbortSignal): Promise<void> {
    const res = await this.fetch(`/apps/${encodeURIComponent(slug)}/events`, { headers: { accept: "text/event-stream" }, signal }, 0);
    await readSse(res, (data) => cb(JSON.parse(data) as DeployEvent), signal);
  }

  /** The log the server keeps (last N lines). */
  async logs(slug: string, n = 500): Promise<string> {
    const res = await this.fetch(`/apps/${encodeURIComponent(slug)}/logs?n=${n}`, {}, 20_000);
    return res.text();
  }

  async followLogs(slug: string, cb: (line: string) => void, signal?: AbortSignal): Promise<void> {
    const res = await this.fetch(`/apps/${encodeURIComponent(slug)}/logs?follow=1`, { headers: { accept: "text/event-stream" }, signal }, 0);
    await readSse(res, cb, signal);
  }

  private async action(slug: string, action: string): Promise<Deployment> {
    const r = await this.json<{ app: Deployment }>(`/apps/${encodeURIComponent(slug)}/${action}`, { method: "POST" }, 60_000);
    return r.app;
  }

  start(slug: string) {
    return this.action(slug, "start");
  }
  stop(slug: string) {
    return this.action(slug, "stop");
  }
  restart(slug: string) {
    return this.action(slug, "restart");
  }
  rollback(slug: string) {
    return this.action(slug, "rollback");
  }

  async remove(slug: string, opts: { data?: boolean } = {}): Promise<void> {
    await this.fetch(`/apps/${encodeURIComponent(slug)}${opts.data ? "?data=1" : ""}`, { method: "DELETE" }, 30_000);
  }
}

/** Parse an SSE stream of `data:` lines. */
async function readSse(res: Response, onData: (data: string) => void, signal?: AbortSignal): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const data = chunk
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (data) onData(data);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export type { DeployTarget };
