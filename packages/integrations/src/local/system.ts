import type { WorkflowValue } from "@polymuse/core";

/**
 * What built-in blocks that reach outside the graph (the project database, the network,
 * secrets, other workflows) call. The engine stays pure: each environment supplies its own
 * bridge. Node processes (desktop main, `polymuse serve`, the deploy server) use the real one
 * in @polymuse/runtime; the desktop renderer forwards calls to its main process over IPC.
 */
export type SystemOp =
  | "db.query"
  | "db.execute"
  | "db.insert"
  | "db.find"
  | "db.update"
  | "db.delete"
  | "http.request"
  | "secret.get"
  | "workflow.call"
  | "workflow.map";

export interface SystemCallContext {
  runId: string;
  nodeId: string;
  signal?: AbortSignal;
}

export interface SystemBridge {
  call(op: SystemOp, args: Record<string, WorkflowValue>, ctx: SystemCallContext): Promise<WorkflowValue>;
}

/** Where no bridge exists (a plain browser tab): say what's needed instead of failing vaguely. */
export const noSystem: SystemBridge = {
  async call(op) {
    throw new Error(`The ${op.split(".")[0] === "db" ? "database" : op.split(".")[0]} blocks need the Polymuse desktop app or \`polymuse serve\`.`);
  }
};
