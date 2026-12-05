/**
 * Polymuse execution host (PRD §10.6), embeddable.
 *
 * A *generic* local bridge between the editor and things a browser cannot reach on
 * its own: MCP Gateways without CORS, and generated Graft packages (Node modules). It
 * exposes no per-function endpoints. Every call names its target as data (tool name /
 * method name), and Graftcode does the cross-language work.
 *
 * Binds to 127.0.0.1 only and rejects non-allow-listed browser origins. Used by the CLI
 * (`server.ts`) and in-process by the desktop app.
 */
import { WebSocketServer, type WebSocket } from "ws";
import type { AddressInfo } from "node:net";
import { PolymuseError } from "@polymuse/core";
import { McpConnection, HOST_PROTOCOL_VERSION, type HostMethod, type HostMethods } from "@polymuse/integrations";
import { GraftManager } from "./grafts";

export interface HostOptions {
  /** 0 picks a free port. */
  port?: number;
  allowedOrigins: string[];
  allowedHosts: string[];
  graftConfig?: string;
  /** Directory Graft packages are resolved from. */
  appDir: string;
  log?: (msg: string) => void;
}

export interface RunningHost {
  port: number;
  url: string;
  grafts: GraftManager;
  close(): Promise<void>;
}

const MAX_CALL_TIMEOUT = 120_000;

export async function startHost(opts: HostOptions): Promise<RunningHost> {
  const log = opts.log ?? ((m: string) => console.log(`[${new Date().toISOString().slice(11, 23)}] ${m}`));
  const allowedHosts = opts.allowedHosts.map((h) => h.trim().toLowerCase());
  const grafts = new GraftManager(opts.graftConfig, opts.appDir);
  const sessions = new Map<string, McpConnection>();
  const started = Date.now();

  function assertAllowedUrl(url: string) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new PolymuseError("INVALID_URL", `Not a valid URL: ${url}`);
    }
    if (!/^https?:$/.test(u.protocol)) throw new PolymuseError("INVALID_URL", "Only http(s) MCP endpoints are supported");
    if (!allowedHosts.includes(u.hostname.toLowerCase())) {
      throw new PolymuseError(
        "HOST_NOT_ALLOWED",
        `${u.hostname} is not an approved endpoint. Add it to POLYMUSE_ALLOWED_HOSTS to allow it.`
      );
    }
  }

  function session(id: string): McpConnection {
    const s = sessions.get(id);
    if (!s) throw new PolymuseError("NO_SESSION", "MCP session not found (reconnect the service)");
    return s;
  }

  type Handlers = { [M in HostMethod]: (p: HostMethods[M]["params"]) => Promise<HostMethods[M]["result"]> };

  const handlers: Handlers = {
    ping: async () => ({ ok: true, version: HOST_PROTOCOL_VERSION, grafts: grafts.count, uptimeMs: Date.now() - started }),

    "mcp.connect": async ({ sessionId, url, headers }) => {
      assertAllowedUrl(url);
      await sessions.get(sessionId)?.close();
      const conn = await McpConnection.connect(url, { headers, clientName: "polymuse-host" });
      sessions.set(sessionId, conn);
      log(`mcp.connect  ${url} (${conn.transport})`);
      return { transport: conn.transport, serverInfo: conn.serverInfo };
    },
    "mcp.listTools": async ({ sessionId }) => session(sessionId).listTools(),
    "mcp.callTool": async ({ sessionId, name, arguments: args, timeoutMs }) =>
      session(sessionId).callTool(name, args, { timeoutMs: Math.min(timeoutMs ?? 15_000, MAX_CALL_TIMEOUT) }),
    "mcp.ping": async ({ sessionId }) => {
      await session(sessionId).ping();
      return { ok: true };
    },
    "mcp.close": async ({ sessionId }) => {
      await sessions.get(sessionId)?.close();
      sessions.delete(sessionId);
      return { ok: true };
    },

    "graft.services": async () => grafts.services(),
    "graft.invoke": async ({ serviceId, method, args }) => ({ value: await grafts.invoke(serviceId, method, args) }),
    "graft.reload": async () => {
      await grafts.load();
      return { ok: true, count: grafts.count };
    }
  };

  await grafts.load();
  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: opts.port ?? 7077,
    maxPayload: 5 * 1024 * 1024,
    verifyClient: ({ origin }: { origin?: string }) => !origin || opts.allowedOrigins.includes(origin)
  });
  await new Promise<void>((resolve, reject) => {
    wss.once("listening", resolve);
    wss.once("error", reject);
  });

  wss.on("connection", (ws: WebSocket) => {
    log("editor connected");
    ws.on("message", async (data) => {
      let msg: { id: number; method: HostMethod; params: unknown };
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      const handler = handlers[msg.method] as ((p: unknown) => Promise<unknown>) | undefined;
      try {
        if (!handler) throw new PolymuseError("UNKNOWN_METHOD", `Unknown host method ${msg.method}`);
        const result = await handler(msg.params ?? {});
        ws.send(JSON.stringify({ id: msg.id, result }));
      } catch (e) {
        const err = e instanceof PolymuseError ? e : new PolymuseError("HOST_ERROR", e instanceof Error ? e.message : String(e));
        if (msg.method !== "mcp.ping") log(`error ${msg.method}: ${err.message}`);
        ws.send(JSON.stringify({ id: msg.id, error: { code: err.code, message: err.message, details: err.details } }));
      }
    });
  });

  const port = (wss.address() as AddressInfo).port;
  log(`Polymuse execution host  ws://127.0.0.1:${port}`);
  log(`graft config: ${opts.graftConfig ?? "(none)"}`);
  for (const g of grafts.services()) {
    log(`  graft ${g.serviceId}  ${g.package}  ${g.available ? `OK (${g.methods?.length ?? 0} methods)` : `UNAVAILABLE: ${g.error}`}`);
  }

  return {
    port,
    url: `ws://127.0.0.1:${port}`,
    grafts,
    async close() {
      for (const s of sessions.values()) await s.close().catch(() => {});
      sessions.clear();
      for (const c of wss.clients) c.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
  };
}
