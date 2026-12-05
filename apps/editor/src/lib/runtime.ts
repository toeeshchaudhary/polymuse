import {
  EventBus,
  FunctionRegistry,
  ResultStore,
  ServiceRegistry,
  createId,
  type ServiceDefinition
} from "@polymuse/core";
import {
  DEFAULT_HOST_URL,
  GraftInvocationAdapter,
  HostClient,
  HostMcpSession,
  LocalInvocationAdapter,
  McpConnection,
  McpInvocationAdapter,
  discoverMcpFunctions,
  graftFunctions,
  graftServiceDefinition,
  hostGraftInvoker,
  nativeFunctions,
  noSystem,
  type McpSession,
  type SystemBridge
} from "@polymuse/integrations";
import { credentialStore } from "@polymuse/persistence";
import type { WorkflowValue } from "@polymuse/core";
import { desktop } from "./desktop";

// Editor runtime: one instance per tab. Owns registries, connections and adapters.
// React reads it through the zustand stores; it never imports React itself.

export type ConnectionMode = "host" | "direct";

export const HOST_URL = (import.meta.env.POLYMUSE_PUBLIC_HOST_URL as string | undefined) ?? DEFAULT_HOST_URL;

export const functions = new FunctionRegistry();
export const services = new ServiceRegistry();
export const bus = new EventBus();
export const results = new ResultStore();
export const host = new HostClient(HOST_URL);

nativeFunctions.forEach((f) => functions.register(f));

const sessions = new Map<string, McpSession>();

/**
 * Database, HTTP, secret and nested-workflow blocks run in the desktop main process (the same
 * project system apps and routes use). In a plain browser they explain they need the desktop app.
 */
const systemBridge: SystemBridge = desktop
  ? { call: async (op, args, ctx) => (await desktop!.system.invoke(op, args, { runId: ctx.runId, nodeId: ctx.nodeId })) as WorkflowValue }
  : noSystem;

export const adapters = {
  local: new LocalInvocationAdapter(systemBridge),
  mcp: new McpInvocationAdapter((id) => sessions.get(id)),
  graft: new GraftInvocationAdapter(hostGraftInvoker(host))
};

export function modeOf(s: ServiceDefinition): ConnectionMode {
  return s.adapterId === "via:direct" ? "direct" : "host";
}

export function sessionInfo(serviceId: string) {
  const s = sessions.get(serviceId);
  return s ? { transport: s.transport, serverInfo: s.serverInfo } : undefined;
}

function log(level: "info" | "success" | "warn" | "error", message: string) {
  bus.emit({ type: "log", runId: "connections", at: new Date().toISOString(), level, message });
}

const inflight = new Set<Promise<void>>();
/** Resolves once in-flight connects/discoveries finish (bounded), so a run never races a reconnect. */
export async function whenSettled(maxMs = 10_000): Promise<void> {
  if (!inflight.size) return;
  await Promise.race([Promise.allSettled([...inflight]), new Promise((r) => setTimeout(r, maxMs))]);
}
function track(p: Promise<void>): Promise<void> {
  inflight.add(p);
  return p.finally(() => inflight.delete(p));
}

/** Connect + discover an MCP service. Never throws; status lands in the service registry. */
export function connectService(def: ServiceDefinition): Promise<void> {
  return track(connectServiceImpl(def));
}

async function connectServiceImpl(def: ServiceDefinition): Promise<void> {
  services.upsert(def);
  if (def.integration === "graft") return syncGrafts();
  if (!def.endpoint) {
    services.setStatus(def.id, { state: "failed", message: "No endpoint configured" });
    return;
  }
  await sessions.get(def.id)?.close().catch(() => undefined);
  sessions.delete(def.id);
  services.setStatus(def.id, { state: "connecting" });
  try {
    const headers = credentialStore.get(def.credentialReference)?.headers;
    const session =
      modeOf(def) === "direct"
        ? await McpConnection.connect(def.endpoint, { headers })
        : await HostMcpSession.connect(host, def.endpoint, headers);
    sessions.set(def.id, session);
    await discover(def);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    services.setStatus(def.id, { state: "failed", message: hint(message, def) });
    log("error", `${def.name}: ${message}`);
  }
}

function hint(message: string, def: ServiceDefinition): string {
  if (modeOf(def) === "direct" && /fetch|network|cors/i.test(message)) {
    return `${message}. Direct mode needs Gateway CORS (--corsConfig); or switch to "via host".`;
  }
  if (/HOST_UNAVAILABLE|not reachable/i.test(message)) return `${message}. Start it with: bun host`;
  return message;
}

export async function discover(def: ServiceDefinition): Promise<void> {
  const session = sessions.get(def.id);
  if (!session) return connectService(def);
  services.setStatus(def.id, { state: "discovering" });
  try {
    const { functions: defs, skipped } = await discoverMcpFunctions(session, def);
    functions.replaceService(def.id, defs);
    services.setStatus(def.id, {
      state: skipped.length ? "degraded" : "connected",
      functionCount: defs.length,
      message: skipped.length ? `${skipped.length} tool(s) skipped` : session.transport
    });
    log("success", `${def.name}: discovered ${defs.length} function(s) via ${session.transport ?? "mcp"}`);
  } catch (e) {
    services.setStatus(def.id, { state: "failed", message: e instanceof Error ? e.message : String(e) });
  }
}

export async function disconnectService(id: string, remove = false): Promise<void> {
  await sessions.get(id)?.close().catch(() => undefined);
  sessions.delete(id);
  // Keep function definitions only while connected: nodes become "unresolved".
  functions.removeService(id);
  if (remove) services.remove(id);
  else services.setStatus(id, { state: "disconnected" });
}

/** Pull Graft services from the host (generated packages live there). */
export function syncGrafts(): Promise<void> {
  return track(syncGraftsImpl());
}

async function syncGraftsImpl(): Promise<void> {
  try {
    const list = await host.request("graft.services", {}, { timeoutMs: 5000 });
    for (const g of list) {
      const existing = services.get(g.serviceId);
      services.upsert(existing ?? graftServiceDefinition(g));
      if (g.available) {
        const defs = graftFunctions(g);
        functions.replaceService(g.serviceId, defs);
        services.setStatus(g.serviceId, { state: "connected", functionCount: defs.length, message: g.package });
      } else {
        functions.removeService(g.serviceId);
        services.setStatus(g.serviceId, { state: "failed", message: g.error ?? "unavailable" });
      }
    }
    // Graft services referenced by the workspace but not configured on the host.
    for (const s of services.list()) {
      if (s.integration === "graft" && !list.some((g) => g.serviceId === s.id)) {
        services.setStatus(s.id, { state: "failed", message: "Not configured in the host's graft.config.json" });
      }
    }
  } catch (e) {
    for (const s of services.list()) {
      if (s.integration === "graft") {
        functions.removeService(s.id);
        services.setStatus(s.id, { state: "failed", message: e instanceof Error ? e.message : String(e) });
      }
    }
  }
}

export function newServiceDefinition(input: {
  name: string;
  endpoint: string;
  language: ServiceDefinition["language"];
  mode: ConnectionMode;
  authHeader?: { name: string; value: string };
}): ServiceDefinition {
  const now = new Date().toISOString();
  let credentialReference: string | undefined;
  if (input.authHeader?.value) {
    credentialReference = createId("cred");
    credentialStore.set(credentialReference, { headers: { [input.authHeader.name || "Authorization"]: input.authHeader.value } });
  }
  return {
    id: createId("svc"),
    name: input.name,
    language: input.language,
    integration: "mcp",
    endpoint: input.endpoint,
    adapterId: input.mode === "direct" ? "via:direct" : "via:host",
    enabled: true,
    createdAt: now,
    updatedAt: now,
    credentialReference
  };
}

async function silentReconnect(def: ServiceDefinition) {
  if (!def.endpoint) return;
  const prev = services.getStatus(def.id);
  try {
    const headers = credentialStore.get(def.credentialReference)?.headers;
    const session =
      modeOf(def) === "direct"
        ? await McpConnection.connect(def.endpoint, { headers })
        : await HostMcpSession.connect(host, def.endpoint, headers);
    await sessions.get(def.id)?.close().catch(() => undefined);
    sessions.set(def.id, session);
    log("info", `${def.name}: reachable again, re-discovering`);
    await discover(def);
  } catch {
    services.setStatus(def.id, prev);
  }
}

/** SC07: detect unavailable services. */
let healthTimer: ReturnType<typeof setInterval> | undefined;
export function startHealthChecks(intervalMs = 8000) {
  clearInterval(healthTimer);
  healthTimer = setInterval(async () => {
    for (const def of services.list()) {
      if (def.integration !== "mcp") continue;
      const st = services.getStatus(def.id);
      const s = sessions.get(def.id);
      if (!["connected", "degraded", "failed"].includes(st.state)) continue;
      if (st.state === "failed") {
        // Full reconnect: a restarted Gateway or host invalidates the old session.
        await silentReconnect(def);
        continue;
      }
      if (!s) continue;
      try {
        await s.ping();
      } catch (e) {
        services.setStatus(def.id, { state: "failed", message: `Unreachable: ${e instanceof Error ? e.message : e}`, functionCount: st.functionCount });
        log("error", `${def.name}: service became unreachable`);
      }
    }
  }, intervalMs);
}
