import { useMemo } from "react";
import { validateWorkflow } from "@polymuse/core";
import { functions } from "../../lib/runtime";
import { AlertTriangle, CircleCheck, CircleX } from "lucide-react";
import { cx } from "../../lib/ui";
import { useRuntime } from "../../stores/runtime";
import { toWorkflowEdges, toWorkflowNodes, useWorkspace } from "../../stores/workspace";

export function useProblems() {
  const nodes = useWorkspace((s) => s.nodes);
  const edges = useWorkspace((s) => s.edges);
  const fnTick = useRuntime((s) => s.fnTick);
  return useMemo(
    () => validateWorkflow({ nodes: toWorkflowNodes(nodes), edges: toWorkflowEdges(edges) }, (id) => functions.resolve(id)),
    // positions don't affect validation, but nodes array identity changes on drag; cheap enough (<1ms for 100 nodes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, edges, fnTick]
  );
}

/** Live graph validation (PRD §12.2). */
export function ProblemsPanel() {
  const report = useProblems();
  const selectOnly = useWorkspace((s) => s.selectOnly);
  const nodes = useWorkspace((s) => s.nodes);
  const problems = report.problems.filter((p) => !(p.code === "CYCLE" && !p.nodeId));
  return (
    <div className="h-full overflow-y-auto pb-2 text-[13px] leading-[1.6]" role="list" aria-label="Problems">
      {problems.length === 0 && (
        <div className="flex items-center gap-2 px-4 py-1 text-muted">
          <CircleCheck size={14} strokeWidth={1.75} className="text-success" aria-hidden />
          No problems. The graph is valid and executable.
        </div>
      )}
      {problems.map((p, i) => {
        const n = nodes.find((x) => x.id === p.nodeId);
        const sev = p.severity === "error" ? "Error" : p.severity === "warning" ? "Warning" : "Info";
        return (
          <div
            key={i}
            role="listitem"
            tabIndex={p.nodeId ? 0 : undefined}
            className={cx("flex h-[22px] items-center gap-2 px-4 text-text", p.nodeId && "cursor-pointer hover:bg-hover focus:bg-selected focus:outline-none")}
            onClick={() => p.nodeId && selectOnly(p.nodeId)}
            onKeyDown={(e) => e.key === "Enter" && p.nodeId && selectOnly(p.nodeId)}
          >
            {p.severity === "error" ? (
              <CircleX size={14} strokeWidth={1.75} className="shrink-0 text-error" aria-label={sev} />
            ) : (
              <AlertTriangle size={14} strokeWidth={1.75} className={cx("shrink-0", p.severity === "warning" ? "text-warn" : "text-muted")} aria-label={sev} />
            )}
            <span className="min-w-0 flex-1 truncate">{p.message}</span>
            {n && <span className="shrink-0 truncate text-[12px] text-muted">{n.data.label || n.data.functionId.split("::").pop()}</span>}
            <span className="w-40 shrink-0 truncate font-mono text-[11.5px] text-faint">{p.code}</span>
          </div>
        );
      })}
    </div>
  );
}
