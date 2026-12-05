import type {
  FunctionDefinition,
  InvocationAdapter,
  InvocationKind,
  NodeExecutionResult,
  WorkflowEdge,
  WorkflowNode,
  WorkflowRunStatus,
  WorkflowValue
} from "../schema/types";
import { PolymuseError, SKIP_CODE, isInvocationOutcome } from "../schema/types";
import { validateValue } from "../schema/validation";
import { createId } from "../schema/workflow";
import { Scheduler } from "../graph/scheduler";
import { validateWorkflow, type FunctionResolver, type GraphLike, type Problem } from "../graph/validator";
import { EventBus, type LogLevel } from "./event-bus";
import { resolveInputs } from "./resolver";
import { ResultStore } from "./result-store";

// Workflow execution engine (PRD §12). No UI or transport knowledge: functions are
// invoked through whichever InvocationAdapter matches their `invocation` kind.

export const DEFAULT_TIMEOUT_MS = 15_000;

/** Problems that make the whole graph un-runnable. Node-level problems only fail that node. */
const STRUCTURAL = new Set([
  "DUPLICATE_NODE",
  "DUPLICATE_EDGE",
  "MISSING_SOURCE",
  "MISSING_TARGET",
  "CYCLE",
  "CONFLICTING_INPUTS",
  "INCOMPATIBLE_TYPES",
  "UNKNOWN_PARAMETER",
  "UNKNOWN_OUTPUT"
]);

export interface ExecuteOptions {
  resolve: FunctionResolver;
  adapters: Partial<Record<InvocationKind, InvocationAdapter>>;
  bus?: EventBus;
  store?: ResultStore;
  defaultTimeoutMs?: number;
  /** Max nodes in flight. 1 = sequential (MVP default). */
  concurrency?: number;
  signal?: AbortSignal;
  /** Restrict the run to these node ids; other upstream results come from `store`. */
  only?: string[];
  runId?: string;
}

export interface RunSummary {
  runId: string;
  status: WorkflowRunStatus;
  results: NodeExecutionResult[];
  problems: Problem[];
  durationMs: number;
}

const now = () => new Date().toISOString();

function langTag(def: FunctionDefinition | undefined): string {
  if (!def) return "UNKNOWN";
  if (def.language === "native") return def.role === "input" ? "INPUT" : def.role === "output" ? "OUTPUT" : "NATIVE";
  if (def.language === "javascript" || def.language === "typescript") return "NODEJS";
  return def.language.toUpperCase();
}

export async function executeWorkflow(graph: GraphLike, opts: ExecuteOptions): Promise<RunSummary> {
  const runId = opts.runId ?? createId("run");
  const bus = opts.bus ?? new EventBus();
  const store = opts.store ?? new ResultStore();
  const started = performance.now();
  const log = (level: LogLevel, message: string, nodeId?: string, language?: string) =>
    bus.emit({ type: "log", runId, at: now(), level, message, nodeId, language });

  const onlySet = opts.only ? new Set(opts.only) : undefined;
  const nodes = onlySet ? graph.nodes.filter((n) => onlySet.has(n.id)) : graph.nodes;
  const edgesInScope = onlySet
    ? graph.edges.filter((e) => onlySet.has(e.sourceNodeId) && onlySet.has(e.targetNodeId))
    : graph.edges;

  bus.emit({ type: "run:start", runId, at: now(), nodeCount: nodes.length, edgeCount: edgesInScope.length });
  log("info", onlySet ? `Executing ${nodes.length} node(s)` : "Workflow execution started");

  const report = validateWorkflow(graph, opts.resolve);
  const relevant = report.problems.filter((p) => !onlySet || !p.nodeId || onlySet.has(p.nodeId));
  const structural = relevant.filter((p) => p.severity === "error" && STRUCTURAL.has(p.code));
  bus.emit({ type: "run:validated", runId, at: now(), problems: relevant, ok: structural.length === 0 });

  const finish = (status: WorkflowRunStatus): RunSummary => {
    const durationMs = Math.round(performance.now() - started);
    bus.emit({ type: "run:complete", runId, at: now(), status, durationMs });
    log(
      status === "success" ? "success" : status === "partial" ? "warn" : "error",
      `Workflow execution ${status === "success" ? "completed" : status} (${durationMs}ms)`
    );
    return {
      runId,
      status,
      results: nodes.map((n) => store.get(n.id)).filter((r): r is NodeExecutionResult => !!r && r.runId === runId),
      problems: relevant,
      durationMs
    };
  };

  if (structural.length) {
    for (const p of structural) log("error", p.message, p.nodeId);
    log("error", "Graph validation failed: execution rejected");
    return finish("failed");
  }
  log("info", `Graph validated: ${nodes.length} nodes, ${edgesInScope.length} edges`);

  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    const r: NodeExecutionResult = { nodeId: n.id, runId, status: "pending" };
    store.set(r);
    bus.emit({ type: "node:status", runId, at: now(), result: r });
  }

  const scheduler = new Scheduler(nodes, edgesInScope);
  const concurrency = Math.max(1, opts.concurrency ?? 1);
  let anyFailed = false;
  let anySucceeded = false;
  let cancelled = false;

  const markBlocked = (ids: string[], cause: string) => {
    for (const id of ids) {
      const r = store.set({
        nodeId: id,
        runId,
        status: "blocked",
        error: { code: "UPSTREAM_FAILED", message: `Blocked: upstream node ${cause} did not succeed` }
      });
      bus.emit({ type: "node:status", runId, at: now(), result: r });
      const def = opts.resolve(byId.get(id)!.functionId);
      log("warn", `BLOCKED  ${def?.remoteName ?? id}`, id, langTag(def));
    }
  };

  /** ok: succeeded; skip: a branch not taken (not a failure); fail: failed, disabled or cancelled. */
  const runOne = async (node: WorkflowNode): Promise<"ok" | "skip" | "fail"> => {
    if (opts.signal?.aborted) return "fail";
    const def = opts.resolve(node.functionId);
    const tag = langTag(def);
    const name = def?.remoteName ?? node.functionId;

    if (node.config.disabled) {
      const r = store.set({ nodeId: node.id, runId, status: "skipped" });
      bus.emit({ type: "node:status", runId, at: now(), result: r });
      log("info", `SKIPPED  ${name} (disabled)`, node.id, tag);
      return "fail";
    }

    const result = await runNode(node, def, graph.edges, store, opts, runId, (r) =>
      bus.emit({ type: "node:status", runId, at: now(), result: r })
    , (level, msg) => log(level, msg, node.id, tag));
    if (result.status === "success") {
      log("success", `SUCCESS  ${name} (${result.durationMs}ms)`, node.id, tag);
      return "ok";
    }
    if (result.status === "skipped") {
      log("info", `SKIPPED  ${name}: ${result.error?.message ?? "branch not taken"}`, node.id, tag);
      return "skip";
    }
    if (result.status === "cancelled") {
      log("warn", `CANCELLED ${name}`, node.id, tag);
      return "fail";
    }
    log("error", `FAILED   ${name}: ${result.error?.message}`, node.id, tag);
    return "fail";
  };

  const inFlight = new Map<string, Promise<void>>();
  while (scheduler.hasReady() || inFlight.size) {
    if (opts.signal?.aborted) {
      cancelled = true;
      break;
    }
    for (const id of scheduler.take(concurrency - inFlight.size)) {
      const node = byId.get(id)!;
      const p = runOne(node).then((outcome) => {
        inFlight.delete(id);
        const status = store.get(id)?.status;
        if (outcome === "ok") anySucceeded = true;
        else if (outcome === "fail" && status !== "skipped" && status !== "cancelled") anyFailed = true;
        // A cancelled node leaves its dependents pending; they are reported as cancelled below.
        if (status === "cancelled") scheduler.complete(id, false);
        // A skipped branch lets its dependents run; they skip themselves unless they join branches.
        else markBlocked(scheduler.complete(id, outcome !== "fail"), id);
      });
      inFlight.set(id, p);
    }
    if (inFlight.size) await Promise.race(inFlight.values());
  }
  if (opts.signal?.aborted) cancelled = true;
  if (cancelled) await Promise.allSettled(inFlight.values());

  // Anything never reached (cancellation) is reported as cancelled.
  for (const n of nodes) {
    const r = store.get(n.id);
    if (r && r.runId === runId && (r.status === "pending" || r.status === "ready")) {
      const c = store.set({ ...r, status: "cancelled" });
      bus.emit({ type: "node:status", runId, at: now(), result: c });
    }
  }

  const status: WorkflowRunStatus = cancelled
    ? "cancelled"
    : !anyFailed && scheduler.blocked.size === 0
      ? "success"
      : anySucceeded
        ? "partial"
        : "failed";
  return finish(status);
}

async function runNode(
  node: WorkflowNode,
  def: FunctionDefinition | undefined,
  edges: WorkflowEdge[],
  store: ResultStore,
  opts: ExecuteOptions,
  runId: string,
  emit: (r: NodeExecutionResult) => void,
  log: (level: LogLevel, msg: string) => void
): Promise<NodeExecutionResult> {
  const startedAt = now();
  const t0 = performance.now();
  const fail = (code: string, message: string, extra: Partial<NodeExecutionResult> = {}) => {
    const r = store.set({
      nodeId: node.id,
      runId,
      status: code === "CANCELLED" ? "cancelled" : "failed",
      startedAt,
      completedAt: now(),
      durationMs: Math.round(performance.now() - t0),
      error: { code, message },
      ...extra
    });
    emit(r);
    return r;
  };

  if (!def) return fail("UNRESOLVED_FUNCTION", `Function "${node.functionId}" is not available`);

  const skip = (message: string, extra: Partial<NodeExecutionResult> = {}) => {
    const r = store.set({
      nodeId: node.id,
      runId,
      status: "skipped",
      startedAt,
      completedAt: now(),
      durationMs: Math.round(performance.now() - t0),
      error: { code: SKIP_CODE, message },
      ...extra
    });
    emit(r);
    return r;
  };
  // A branch upstream wasn't taken: this node doesn't run either, unless it joins branches.
  if (!def.acceptsSkipped) {
    const skippedFrom = edges.find((e) => e.targetNodeId === node.id && isBranchSkip(store.get(e.sourceNodeId), runId));
    if (skippedFrom) return skip(`Branch not taken (${skippedFrom.sourceNodeId} was skipped)`);
  }

  const adapter = opts.adapters[def.invocation];
  if (!adapter) return fail("NO_ADAPTER", `No invocation adapter registered for "${def.invocation}"`);

  let inputs: Record<string, WorkflowValue>;
  try {
    inputs = resolveInputs(node, def, edges, (id) => store.get(id), def.acceptsSkipped).values;
  } catch (e) {
    const err = e instanceof PolymuseError ? e : new PolymuseError("INPUT_RESOLUTION", String(e));
    return fail(err.code, err.message);
  }
  for (const p of def.parameters) {
    if (inputs[p.name] === undefined) continue;
    // Module functions take lists and objects through text parameters; the adapter encodes them.
    if (acceptsJsonText(def, p.type, inputs[p.name])) continue;
    const msg = validateValue(inputs[p.name], p.type, p.name);
    if (msg) return fail("INVALID_INPUT", msg, { resolvedInputs: inputs });
  }

  const running = store.set({ nodeId: node.id, runId, status: "running", startedAt, resolvedInputs: inputs });
  emit(running);
  log("info", `${def.invocation.toUpperCase().padEnd(6)} ${def.remoteName}`);

  const timeoutMs = node.config.timeoutMs ?? opts.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = 1 + (def.isIdempotent ? Math.max(0, node.config.retryCount ?? 0) : 0);
  let lastError: PolymuseError | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (opts.signal?.aborted) return fail("CANCELLED", "Run cancelled", { resolvedInputs: inputs });
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    opts.signal?.addEventListener("abort", onAbort);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          ctrl.abort();
          reject(
            new PolymuseError(
              "TIMEOUT",
              `Timed out after ${timeoutMs}ms. The remote call may still complete on the service: local cancellation does not stop it.`
            )
          );
        }, timeoutMs);
      });
      const cancel = new Promise<never>((_, reject) => {
        ctrl.signal.addEventListener("abort", () => {
          if (opts.signal?.aborted) reject(new PolymuseError("CANCELLED", "Run cancelled"));
        });
      });
      const raw = await Promise.race([
        adapter.invoke(def, inputs, { runId, nodeId: node.id, timeoutMs, signal: ctrl.signal }),
        timeout,
        cancel
      ]);
      const out = isInvocationOutcome(raw) ? raw : { value: raw as WorkflowValue, raw: undefined };
      const r = store.set({
        nodeId: node.id,
        runId,
        status: "success",
        resolvedInputs: inputs,
        output: out.value,
        raw: out.raw,
        startedAt,
        completedAt: now(),
        durationMs: Math.round(performance.now() - t0),
        attempts: attempt
      });
      emit(r);
      return r;
    } catch (e) {
      lastError =
        e instanceof PolymuseError
          ? e
          : new PolymuseError("INVOCATION_FAILED", e instanceof Error ? e.message : String(e));
      if (lastError.code === SKIP_CODE) return skip(lastError.message, { resolvedInputs: inputs });
      if (lastError.code === "CANCELLED") break;
      if (attempt < maxAttempts) log("warn", `retry ${attempt}/${maxAttempts - 1} after: ${lastError.message}`);
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }
  }
  return fail(lastError!.code, lastError!.message, {
    resolvedInputs: inputs,
    attempts: maxAttempts,
    error: { code: lastError!.code, message: lastError!.message, details: lastError!.details }
  });
}

/** A node that skipped because a branch wasn't taken (not one that was disabled). */
export function isBranchSkip(r: NodeExecutionResult | undefined, runId: string): boolean {
  return !!r && r.runId === runId && r.status === "skipped" && r.error?.code === SKIP_CODE;
}

/**
 * Graftcode carries lists and objects to module functions as JSON text, so a text parameter
 * on a module function accepts them and the MCP adapter encodes them on the way out.
 */
export function acceptsJsonText(def: FunctionDefinition, type: { type: string }, value: WorkflowValue | undefined): boolean {
  return def.invocation === "mcp" && type.type === "string" && value !== null && typeof value === "object";
}
