import type { NodeExecutionResult, WorkflowValue } from "../schema/types";

export const MAX_OUTPUT_BYTES = 1_000_000; // PRD §20: 1 MB per node

export function approxSize(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return Infinity;
  }
}

/** Keeps the latest result per node; outputs over the cap are replaced by a marker. */
export class ResultStore {
  private results = new Map<string, NodeExecutionResult>();

  set(result: NodeExecutionResult): NodeExecutionResult {
    let r = result;
    if (r.output !== undefined && approxSize(r.output) > MAX_OUTPUT_BYTES) {
      r = {
        ...r,
        status: "failed",
        output: undefined,
        error: {
          code: "OUTPUT_TOO_LARGE",
          message: `Output exceeds ${MAX_OUTPUT_BYTES} bytes and was discarded`
        }
      };
    }
    if (r.raw !== undefined && approxSize(r.raw) > MAX_OUTPUT_BYTES) r = { ...r, raw: "[raw response truncated]" };
    this.results.set(r.nodeId, r);
    return r;
  }

  get(nodeId: string): NodeExecutionResult | undefined {
    return this.results.get(nodeId);
  }

  output(nodeId: string): WorkflowValue | undefined {
    return this.results.get(nodeId)?.output;
  }

  delete(nodeId: string) {
    this.results.delete(nodeId);
  }

  clear() {
    this.results.clear();
  }

  all(): NodeExecutionResult[] {
    return [...this.results.values()];
  }

  /** Seed from a previous run (used for "run this node" with cached upstream results). */
  load(results: Iterable<NodeExecutionResult>) {
    for (const r of results) this.results.set(r.nodeId, r);
  }
}
