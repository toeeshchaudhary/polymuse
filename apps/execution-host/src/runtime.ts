import {
  EventBus,
  FunctionRegistry,
  executeWorkflow,
  type ExecutionEvent,
  type RunSummary,
  type WorkflowDocument
} from "@polymuse/core";
import {
  GraftInvocationAdapter,
  LocalInvocationAdapter,
  McpConnection,
  McpInvocationAdapter,
  discoverMcpFunctions,
  graftFunctions,
  nativeFunctions,
  type SystemBridge
} from "@polymuse/integrations";
import { GraftManager } from "./grafts";

// Headless runtime: the same core engine the editor uses, wired for Node.
// Proves the engine has no React dependency (PRD §9.1).

export interface HeadlessOptions {
  graftConfig?: string;
  baseDir: string;
  /** serviceId → MCP URL overrides */
  endpoints?: Record<string, string>;
  onEvent?: (e: ExecutionEvent) => void;
  /** Database, network, secrets and nested workflows for the built-in blocks that need them. */
  system?: SystemBridge;
  signal?: AbortSignal;
}

export async function runHeadless(doc: WorkflowDocument, opts: HeadlessOptions): Promise<RunSummary> {
  const registry = new FunctionRegistry();
  nativeFunctions.forEach((f) => registry.register(f));

  const sessions = new Map<string, McpConnection>();
  for (const s of doc.services) {
    if (s.integration !== "mcp" || !s.enabled) continue;
    const url = opts.endpoints?.[s.id] ?? s.endpoint;
    if (!url) continue;
    try {
      const conn = await McpConnection.connect(url, { clientName: "polymuse-cli" });
      sessions.set(s.id, conn);
      const { functions } = await discoverMcpFunctions(conn, s);
      registry.replaceService(s.id, functions);
      opts.onEvent?.({ type: "log", runId: "-", at: new Date().toISOString(), level: "info", message: `connected ${s.name} (${url}): ${functions.length} functions` });
    } catch (e) {
      opts.onEvent?.({ type: "log", runId: "-", at: new Date().toISOString(), level: "error", message: `could not connect ${s.name} (${url}): ${e instanceof Error ? e.message : e}` });
    }
  }

  const grafts = new GraftManager(opts.graftConfig, opts.baseDir);
  await grafts.load();
  for (const g of grafts.services()) {
    if (g.available) registry.replaceService(g.serviceId, graftFunctions(g));
  }

  const bus = new EventBus();
  if (opts.onEvent) bus.on(opts.onEvent);
  try {
    return await executeWorkflow(doc, {
      resolve: (id) => registry.resolve(id),
      adapters: {
        local: new LocalInvocationAdapter(opts.system),
        mcp: new McpInvocationAdapter((id) => sessions.get(id)),
        graft: new GraftInvocationAdapter((serviceId, method, args) => grafts.invoke(serviceId, method, args))
      },
      bus,
      signal: opts.signal
    });
  } finally {
    await Promise.all([...sessions.values()].map((s) => s.close()));
  }
}
