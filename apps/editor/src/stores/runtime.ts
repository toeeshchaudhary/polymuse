import { create } from "zustand";
import {
  executeWorkflow,
  type LogLevel,
  type NodeExecutionResult,
  type WorkflowRunStatus
} from "@polymuse/core";
import { adapters, bus, functions, host, results, services, whenSettled } from "../lib/runtime";
import type { HostState } from "@polymuse/integrations";
import { useWorkspace } from "./workspace";
import { useProject } from "./project";

/**
 * A run started right after a project opens (an app view's auto-run, Ctrl+Enter, Muse) can come
 * before a module's Gateway is up or its functions are discovered. Wait for those modules, while
 * they are still on their way, instead of failing with "function not available".
 */
async function waitForModules(doc: { nodes: { functionId: string }[] }, say: (m: string) => void, signal: AbortSignal, maxMs = 180_000) {
  const pending = () => {
    const gws = useProject.getState().gateways;
    const mods = new Set<string>();
    for (const n of doc.nodes) {
      const m = /^mod:([^:]+)::/.exec(n.functionId)?.[1];
      if (!m || functions.resolve(n.functionId)) continue;
      const gw = gws[m];
      // Building/starting, or just up and not discovered yet. A failed or stopped module won't come,
      // and one that has been running a while simply doesn't have that function.
      if (gw && (gw.status === "building" || gw.status === "starting" || gw.status === "restarting" || (gw.status === "running" && Date.now() - gw.since < 15_000))) mods.add(m);
    }
    return [...mods];
  };
  const t0 = Date.now();
  let told = false;
  for (let list = pending(); list.length && Date.now() - t0 < maxMs && !signal.aborted; list = pending()) {
    if (!told) {
      say(`Waiting for ${list.join(", ")} to start…`);
      told = true;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

export interface LogEntry {
  seq: number;
  at: string;
  level: LogLevel;
  message: string;
  runId: string;
  nodeId?: string;
  language?: string;
}

interface RuntimeState {
  fnTick: number;
  svcTick: number;
  hostState: HostState;
  results: Record<string, NodeExecutionResult>;
  logs: LogEntry[];
  running: boolean;
  runStatus?: WorkflowRunStatus;
  lastRunId?: string;
  lastDurationMs?: number;
  toast?: { message: string; level: "info" | "error" | "success"; at: number };
  run: (only?: string[]) => Promise<void>;
  cancel: () => void;
  clearLogs: () => void;
  clearResults: () => void;
  notify: (message: string, level?: "info" | "error" | "success") => void;
}

const MAX_LOGS = 2000;
let seq = 0;
let abort: AbortController | undefined;

export const useRuntime = create<RuntimeState>((set, get) => ({
  fnTick: 0,
  svcTick: 0,
  hostState: host.state,
  results: {},
  logs: [],
  running: false,

  run: async (only) => {
    if (get().running) return;
    // An empty canvas has nothing to run; "Run succeeded · 0 ms" would only mislead.
    if (useWorkspace.getState().nodes.length === 0) {
      get().notify("The canvas is empty. Add a block or open a workflow from the Explorer, then run.", "info");
      return;
    }
    abort = new AbortController();
    if (!only) {
      results.clear();
      set({ results: {} });
    }
    set({ running: true, runStatus: "running" });
    await whenSettled();
    await waitForModules(useWorkspace.getState().toDocument(), (m) => get().notify(m, "info"), abort.signal);
    const doc = useWorkspace.getState().toDocument();
    try {
      const summary = await executeWorkflow(doc, {
        resolve: (id) => functions.resolve(id),
        adapters,
        bus,
        store: results,
        signal: abort.signal,
        only,
        defaultTimeoutMs: Number(import.meta.env.POLYMUSE_PUBLIC_TIMEOUT_MS ?? 15000)
      });
      set({ runStatus: summary.status, lastRunId: summary.runId, lastDurationMs: summary.durationMs });
    } catch (e) {
      set({ runStatus: "failed" });
      get().notify(`Execution error: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      set({ running: false });
      abort = undefined;
    }
  },

  cancel: () => abort?.abort(),
  clearLogs: () => set({ logs: [] }),
  clearResults: () => {
    results.clear();
    set({ results: {}, runStatus: undefined });
  },
  notify: (message, level = "info") => set({ toast: { message, level, at: Date.now() } })
}));

// ---- wire core events into the store -------------------------------------------------

let pendingLogs: LogEntry[] = [];
let pendingResults: Record<string, NodeExecutionResult> = {};
let flushScheduled = false;
const flush = () => {
  flushScheduled = false;
  const logs = pendingLogs;
  const res = pendingResults;
  pendingLogs = [];
  pendingResults = {};
  useRuntime.setState((s) => ({
    logs: logs.length ? [...s.logs, ...logs].slice(-MAX_LOGS) : s.logs,
    results: Object.keys(res).length ? { ...s.results, ...res } : s.results
  }));
};
const schedule = () => {
  if (flushScheduled) return;
  flushScheduled = true;
  requestAnimationFrame(flush);
};

bus.on((e) => {
  if (e.type === "log") {
    pendingLogs.push({ seq: ++seq, at: e.at, level: e.level, message: e.message, runId: e.runId, nodeId: e.nodeId, language: e.language });
    schedule();
  } else if (e.type === "node:status") {
    pendingResults[e.result.nodeId] = e.result;
    schedule();
  }
});

functions.subscribe(() => useRuntime.setState((s) => ({ fnTick: s.fnTick + 1 })));
services.subscribe(() => useRuntime.setState((s) => ({ svcTick: s.svcTick + 1 })));
host.onState((hostState) => useRuntime.setState({ hostState }));

/** Log lines from outside the editor's own runs (workflows called through the workflow API). */
export function pushExternalLog(e: Omit<LogEntry, "seq">) {
  pendingLogs.push({ ...e, seq: ++seq });
  schedule();
}
