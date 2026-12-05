import type { FunctionDefinition, WorkflowValue } from "@polymuse/core";
import { Visualize } from "../viz/Visualize";

/**
 * Renders an output node's value. Every renderer goes through Visualize, so any output can be
 * an image, a labelled chart, a table or JSON; the renderer only picks the first view.
 */
export function OutputView({ def, value, compact }: { def: FunctionDefinition; value: WorkflowValue | undefined; compact?: boolean }) {
  if (value === undefined) return <div className="py-3 text-center text-[12px] text-muted">Run to see output</div>;

  if (def.renderer === "chart") {
    // The Chart node wraps its inputs as { series, highlight }.
    const v = value as { series?: WorkflowValue; highlight?: WorkflowValue } | null;
    const isWrapped = !!v && typeof v === "object" && !Array.isArray(v) && "series" in v;
    const series = isWrapped ? v.series : value;
    const hl = isWrapped && Array.isArray(v.highlight) ? new Set((v.highlight as WorkflowValue[]).filter((x): x is number => typeof x === "number")) : undefined;
    return (
      <>
        <Visualize value={series} prefer="chart" compact={compact} highlight={hl} />
        {hl && hl.size > 0 && (
          <div className="mt-1 flex items-center gap-1.5 text-[12px] text-error">
            <span className="h-2 w-2 rounded-[1px] bg-error" aria-hidden /> {hl.size} unusual value{hl.size === 1 ? "" : "s"}
          </div>
        )}
      </>
    );
  }
  if (def.renderer === "table") return <Visualize value={value} prefer="table" compact={compact} />;
  if (def.renderer === "json") return <Visualize value={value} prefer="json" compact={compact} />;
  if (def.renderer === "text" && typeof value === "string" && !value.trim().startsWith("data:image") && !value.trim().startsWith("<svg"))
    return (
      <pre className="nodrag nowheel max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-obsidian p-2 font-mono text-[12px] leading-relaxed text-text">{value}</pre>
    );
  return <Visualize value={value} compact={compact} />;
}
