import type { WorkflowEdge, WorkflowNode } from "../schema/types";

/**
 * Dependency-count scheduler (Kahn's algorithm, incremental). The executor asks for
 * ready nodes, runs them (sequentially or in parallel), and reports completion.
 * A failed node marks its whole downstream closure as blocked.
 */
export class Scheduler {
  private pendingDeps = new Map<string, number>();
  private dependents = new Map<string, string[]>();
  private order = new Map<string, number>();
  private queue: string[] = [];
  private done = new Set<string>();
  readonly blocked = new Set<string>();

  constructor(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
    nodes.forEach((n, i) => {
      this.order.set(n.id, i);
      this.pendingDeps.set(n.id, 0);
      this.dependents.set(n.id, []);
    });
    const seen = new Set<string>();
    for (const e of edges) {
      const key = `${e.sourceNodeId}->${e.targetNodeId}`;
      if (seen.has(key) || !this.order.has(e.sourceNodeId) || !this.order.has(e.targetNodeId)) continue;
      seen.add(key);
      this.pendingDeps.set(e.targetNodeId, this.pendingDeps.get(e.targetNodeId)! + 1);
      this.dependents.get(e.sourceNodeId)!.push(e.targetNodeId);
    }
    for (const n of nodes) if (this.pendingDeps.get(n.id) === 0) this.queue.push(n.id);
  }

  /** Take up to `max` ready nodes off the queue. */
  take(max = Infinity): string[] {
    this.queue.sort((a, b) => this.order.get(a)! - this.order.get(b)!);
    return this.queue.splice(0, max);
  }

  hasReady(): boolean {
    return this.queue.length > 0;
  }

  /** Report a node finished. On failure, returns the ids that became blocked. */
  complete(id: string, succeeded: boolean): string[] {
    this.done.add(id);
    if (!succeeded) return this.blockDownstream(id);
    for (const next of this.dependents.get(id) ?? []) {
      if (this.blocked.has(next)) continue;
      const d = this.pendingDeps.get(next)! - 1;
      this.pendingDeps.set(next, d);
      if (d === 0) this.queue.push(next);
    }
    return [];
  }

  private blockDownstream(id: string): string[] {
    const newly: string[] = [];
    const stack = [...(this.dependents.get(id) ?? [])];
    while (stack.length) {
      const n = stack.pop()!;
      if (this.blocked.has(n) || this.done.has(n)) continue;
      this.blocked.add(n);
      newly.push(n);
      stack.push(...(this.dependents.get(n) ?? []));
    }
    this.queue = this.queue.filter((q) => !this.blocked.has(q));
    return newly;
  }
}
