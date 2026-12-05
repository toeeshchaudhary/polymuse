import { PolymuseError, createId, type WorkflowValue } from "@polymuse/core";
import type { GraftInvoker } from "../graft/adapter";
import type { McpSession } from "../mcp/client";
import type { McpCallResultLike, McpToolLike } from "../mcp/normalization";
import { DEFAULT_HOST_URL, type HostMethod, type HostMethods, type HostResponse } from "./protocol";

export type HostState = "connecting" | "open" | "closed";

/** WebSocket client for the execution host. Works in browsers and Node 22+. */
export class HostClient {
  private ws?: WebSocket;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer?: ReturnType<typeof setTimeout> }>();
  private listeners = new Set<(s: HostState) => void>();
  private opening?: Promise<void>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private closedByUser = false;
  state: HostState = "closed";

  constructor(public url: string = DEFAULT_HOST_URL, private autoReconnect = true) {}

  /** Point the client at another host (the desktop app's host listens on a free port). */
  setUrl(url: string) {
    if (url === this.url) return;
    this.url = url;
    if (this.ws && this.state !== "closed") this.ws.close();
  }

  onState(fn: (s: HostState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private setState(s: HostState) {
    this.state = s;
    for (const l of this.listeners) l(s);
  }

  connect(): Promise<void> {
    if (this.state === "open") return Promise.resolve();
    if (this.opening) return this.opening;
    this.closedByUser = false;
    this.setState("connecting");
    this.opening = new Promise<void>((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        this.opening = undefined;
        this.setState("closed");
        reject(new PolymuseError("HOST_UNAVAILABLE", `Cannot open ${this.url}: ${String(e)}`));
        return;
      }
      this.ws = ws;
      ws.onopen = () => {
        this.opening = undefined;
        this.setState("open");
        resolve();
      };
      ws.onerror = () => {
        if (this.state === "connecting") {
          this.opening = undefined;
          reject(new PolymuseError("HOST_UNAVAILABLE", `Execution host not reachable at ${this.url}`));
        }
      };
      ws.onclose = () => {
        this.opening = undefined;
        this.setState("closed");
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new PolymuseError("HOST_DISCONNECTED", "Execution host connection closed"));
        }
        this.pending.clear();
        if (this.autoReconnect && !this.closedByUser) {
          clearTimeout(this.retryTimer);
          this.retryTimer = setTimeout(() => this.connect().catch(() => undefined), 2000);
        }
      };
      ws.onmessage = (ev) => {
        let msg: HostResponse;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if ("error" in msg) p.reject(new PolymuseError(msg.error.code, msg.error.message, msg.error.details as WorkflowValue));
        else p.resolve(msg.result);
      };
    });
    return this.opening;
  }

  close() {
    this.closedByUser = true;
    clearTimeout(this.retryTimer);
    this.ws?.close();
  }

  async request<M extends HostMethod>(
    method: M,
    params: HostMethods[M]["params"],
    opts: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<HostMethods[M]["result"]> {
    if (this.state !== "open") await this.connect();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timeoutMs = opts.timeoutMs ?? 30_000;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new PolymuseError("HOST_TIMEOUT", `Host did not answer ${method} within ${timeoutMs}ms`));
      }, timeoutMs);
      opts.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new PolymuseError("CANCELLED", "Cancelled locally (the remote call may still complete)"));
      });
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.ws!.send(JSON.stringify({ id, method, params }));
    });
  }
}

/** MCP session proxied through the host (used when the browser can't reach the Gateway directly). */
export class HostMcpSession implements McpSession {
  readonly sessionId = createId("mcp");
  serverInfo?: { name?: string; version?: string };
  transport?: string;

  private constructor(private host: HostClient, public readonly url: string) {}

  static async connect(host: HostClient, url: string, headers?: Record<string, string>): Promise<HostMcpSession> {
    const s = new HostMcpSession(host, url);
    const r = await host.request("mcp.connect", { sessionId: s.sessionId, url, headers }, { timeoutMs: 20_000 });
    s.serverInfo = r.serverInfo;
    s.transport = `host → ${r.transport ?? "mcp"}`;
    return s;
  }

  listTools(): Promise<McpToolLike[]> {
    return this.host.request("mcp.listTools", { sessionId: this.sessionId });
  }

  callTool(name: string, args: Record<string, unknown>, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<McpCallResultLike> {
    return this.host.request(
      "mcp.callTool",
      { sessionId: this.sessionId, name, arguments: args, timeoutMs: opts.timeoutMs },
      { signal: opts.signal, timeoutMs: (opts.timeoutMs ?? 15_000) + 2_000 }
    );
  }

  async ping(): Promise<void> {
    await this.host.request("mcp.ping", { sessionId: this.sessionId }, { timeoutMs: 5_000 });
  }

  async close(): Promise<void> {
    await this.host.request("mcp.close", { sessionId: this.sessionId }).catch(() => undefined);
  }
}

export function hostGraftInvoker(host: HostClient): GraftInvoker {
  return async (serviceId, method, args, ctx) => {
    const r = await host.request(
      "graft.invoke",
      { serviceId, method, args, timeoutMs: ctx.timeoutMs },
      { signal: ctx.signal, timeoutMs: ctx.timeoutMs + 2_000 }
    );
    return r.value;
  };
}
