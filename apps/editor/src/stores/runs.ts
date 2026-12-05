import { create } from "zustand";
import type { NodeExecutionResult, WorkflowRunStatus } from "@polymuse/core";
import type { WorkflowRunRecord } from "@polymuse/ide-protocol";
import { desktop } from "../lib/desktop";
import { results } from "../lib/runtime";
import { pushExternalLog, useRuntime } from "./runtime";

/**
 * Workflows run outside the canvas (by apps, HTTP routes, schedules, Muse), mirrored from the
 * main process so any of them can be laid over the canvas.
 */
interface RunsState {
  runs: WorkflowRunRecord[];
}

const MAX = 60;
export const useRuns = create<RunsState>(() => ({ runs: [] }));

/** Load the main process's history (call when a project opens). */
export async function loadRuns() {
  if (!desktop) return;
  try {
    useRuns.setState({ runs: (await desktop.workflows.runs()).slice(0, MAX) });
  } catch {
    useRuns.setState({ runs: [] });
  }
}

let wired = false;
export function wireRuns() {
  if (wired || !desktop) return;
  wired = true;
  desktop.workflows.onRun((record) => useRuns.setState((s) => ({ runs: [record, ...s.runs.filter((r) => r.id !== record.id)].slice(0, MAX) })));
  // The toast holds one message; every warning also goes to the run trace.
  desktop.workflows.onWarnings((list) => {
    if (!list.length) return;
    const at = new Date().toISOString();
    for (const message of list) pushExternalLog({ at, level: "warn", message, runId: "warnings" });
    useRuntime.getState().notify(list.length === 1 ? list[0] : `${list[0]} (+${list.length - 1} more in the run trace)`, "error");
  });
  void loadRuns();
}

export function runLabel(r: WorkflowRunRecord): string {
  if (r.trigger) return r.trigger;
  return { api: "app call", route: "route", schedule: "schedule", muse: "Muse", call: "called", cli: "CLI" }[r.source] ?? r.source;
}

export function relativeTime(at: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return new Date(at).toLocaleDateString();
}

/** Open the run's workflow and show every node's result from that run on the canvas. */
export async function showRun(record: WorkflowRunRecord) {
  const { openWorkflowFile } = await import("../lib/project-actions");
  await openWorkflowFile(`workflows/${record.workflow}.polymuse.json`);
  const list = record.results as unknown as NodeExecutionResult[];
  results.clear();
  results.load(list);
  useRuntime.setState({
    results: Object.fromEntries(list.map((r) => [r.nodeId, r])),
    runStatus: record.status as WorkflowRunStatus,
    lastRunId: record.id,
    lastDurationMs: record.durationMs
  });
  useRuntime.getState().notify(`Showing the ${runLabel(record)} run from ${relativeTime(record.at)}`, "info");
}
