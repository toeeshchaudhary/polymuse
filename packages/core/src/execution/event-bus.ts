import type { Problem } from "../graph/validator";
import type { NodeExecutionResult, WorkflowRunStatus } from "../schema/types";

export type LogLevel = "debug" | "info" | "success" | "warn" | "error";

export type ExecutionEvent =
  | { type: "run:start"; runId: string; at: string; nodeCount: number; edgeCount: number }
  | { type: "run:validated"; runId: string; at: string; problems: Problem[]; ok: boolean }
  | { type: "node:status"; runId: string; at: string; result: NodeExecutionResult }
  | { type: "log"; runId: string; at: string; level: LogLevel; message: string; nodeId?: string; language?: string }
  | { type: "run:complete"; runId: string; at: string; status: WorkflowRunStatus; durationMs: number };

type Handler = (e: ExecutionEvent) => void;

export class EventBus {
  private handlers = new Set<Handler>();

  on(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  emit(e: ExecutionEvent): void {
    for (const h of this.handlers) {
      try {
        h(e);
      } catch {
        // a broken subscriber must never break execution
      }
    }
  }
}
