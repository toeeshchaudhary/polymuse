import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { RESULT_PORT, formatType, type FunctionDefinition, type FunctionParameter, type NodeExecutionStatus } from "@polymuse/core";
import { functions } from "../../lib/runtime";
import { Link2 } from "lucide-react";
import { LANG_COLOR, cx, nodeKindLabel, preview } from "../../lib/ui";
import { analyze, summarize } from "../viz/analyze";
import { StateGlyph, type GlyphState } from "../sidebar/StateGlyph";
import { useRuntime } from "../../stores/runtime";
import { useWorkspace, type PMNode } from "../../stores/workspace";
import { OutputView } from "./OutputView";
import { ValueEditor } from "./ValueEditor";

const STATUS: Record<NodeExecutionStatus, { glyph: GlyphState; label: string }> = {
  pending: { glyph: "idle", label: "Pending" },
  ready: { glyph: "idle", label: "Ready" },
  running: { glyph: "busy", label: "Running" },
  success: { glyph: "ok", label: "Succeeded" },
  failed: { glyph: "error", label: "Failed" },
  blocked: { glyph: "warn", label: "Blocked" },
  cancelled: { glyph: "idle", label: "Cancelled" },
  skipped: { glyph: "idle", label: "Skipped" }
};

/** Port colours by type; all clear 3:1 on the #1f1f1f canvas and #181818 panels. */
function typeColor(t: FunctionParameter["type"]["type"]): string {
  switch (t) {
    case "number":
    case "integer":
      return "#4ec9b0";
    case "string":
      return "#3fb950";
    case "boolean":
      return "#d29922";
    case "array":
      return "#c586c0";
    case "object":
      return "#d7ba7d";
    default:
      return "#9d9d9d";
  }
}

function NodePort({ param, connected, literal }: { param: FunctionParameter; connected: boolean; literal: string }) {
  return (
    <div className="relative flex items-center gap-2 px-3 py-[3px]">
      <Handle
        type="target"
        position={Position.Left}
        id={param.name}
        style={{ background: typeColor(param.type.type), left: -5 }}
      />
      <span className={cx("font-mono text-[12px]", param.required ? "text-text" : "text-muted")}>
        {param.name}
        {!param.required && "?"}
      </span>
      {param.type.type !== "unknown" && <span className="font-mono text-[11px] text-faint">{formatType(param.type)}</span>}
      <span className="ml-auto flex max-w-[110px] items-center truncate font-mono text-[11px] text-muted">
        {connected ? <Link2 size={13} strokeWidth={1.75} className="text-muted" aria-label="Connected" /> : literal}
      </span>
    </div>
  );
}

function FunctionNodeImpl({ id, data, selected }: NodeProps<PMNode>) {
  useRuntime((s) => s.fnTick); // re-render when the registry changes
  const result = useRuntime((s) => s.results[id]);
  const edges = useWorkspace((s) => s.edges);
  const setParameter = useWorkspace((s) => s.setParameter);
  const checkpoint = useWorkspace((s) => s.checkpoint);
  const def: FunctionDefinition | undefined = functions.resolve(data.functionId);
  const color = def ? LANG_COLOR[def.language] : "#f85149";
  const status = result?.status;
  const connected = new Set(edges.filter((e) => e.target === id).map((e) => e.targetHandle));
  const isInput = def?.role === "input";
  const isOutput = def?.role === "output";
  const disabled = data.config.disabled;

  const st = status ? STATUS[status] : undefined;

  return (
    <div
      className={cx(
        "relative min-w-[230px] max-w-[320px] rounded-md border bg-panel shadow-[0_6px_18px_-10px_rgba(0,0,0,0.8)]",
        selected ? "border-accent" : def ? "border-border-strong" : "border-dashed border-error",
        disabled && "opacity-50"
      )}
      aria-busy={status === "running"}
    >
      {status === "running" && <div className="pm-progress" aria-hidden />}
      {/* header */}
      <div className="flex items-center gap-1.5 px-3 pt-2 text-[11.5px] text-muted">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
        <span>{nodeKindLabel(def)}</span>
        {def && def.invocation !== "local" && <span className="text-faint">· {def.invocation === "graft" ? "Graft" : "MCP"}</span>}
        <span className="ml-auto flex items-center gap-1.5">
          {result?.durationMs !== undefined && status === "success" && <span className="font-mono text-[11px] tabular">{result.durationMs}ms</span>}
          {st && <StateGlyph state={st.glyph} label={st.label} size={13} />}
        </span>
      </div>
      <div className="px-3 pb-2">
        <div className="truncate text-[13.5px] font-medium text-bright">{data.label || def?.displayName || "Unresolved function"}</div>
        <div className="truncate font-mono text-[11px] text-muted">{def ? def.remoteName : data.functionId}</div>
      </div>

      {/* inputs */}
      {def && isInput ? (
        <div className="border-t border-border px-3 py-2">
          {def.parameters.map((p) => (
            <ValueEditor
              key={p.name}
              compact
              type={p.type}
              multiline={def.remoteName === "csv_input"}
              value={data.parameters[p.name]}
              onFocus={checkpoint}
              onChange={(v) => setParameter(id, p.name, v)}
            />
          ))}
        </div>
      ) : def && def.parameters.length > 0 ? (
        <div className="border-t border-border py-1.5">
          {def.parameters.map((p) => (
            <NodePort
              key={p.name}
              param={p}
              connected={connected.has(p.name)}
              literal={data.parameters[p.name] !== undefined ? preview(data.parameters[p.name], 18) : p.defaultValue !== undefined ? `= ${preview(p.defaultValue, 14)}` : p.required ? "required" : ""}
            />
          ))}
        </div>
      ) : null}

      {/* unresolved: keep handles for existing edges so they still render */}
      {!def &&
        [...connected].map((h) => (
          <div key={h} className="relative px-3 py-[3px] font-mono text-[12px] text-muted">
            <Handle type="target" position={Position.Left} id={h ?? undefined} style={{ background: "#f85149", left: -5 }} />
            {h}
          </div>
        ))}

      {/* output */}
      {def && isOutput ? (
        <div className="border-t border-border p-2">
          <OutputView def={def} value={result?.status === "success" ? result.output : undefined} compact />
        </div>
      ) : (
        <div className="relative flex items-center justify-end gap-2 border-t border-border px-3 py-1.5">
          <span className="max-w-[170px] truncate font-mono text-[11px] text-muted">
            {result?.status === "success" ? (["image", "plotly"].includes(analyze(result.output).kind) ? summarize(result.output) : preview(result.output, 32)) : def ? formatType(def.output) : ""}
          </span>
          <span className="font-mono text-[12px] text-text">{RESULT_PORT}</span>
          <Handle type="source" position={Position.Right} id={RESULT_PORT} style={{ background: def ? typeColor(def.output.type) : "#f85149", right: -5 }} />
        </div>
      )}

      {result?.error && (status === "failed" || status === "blocked") && (
        <div
          className={cx(
            "rounded-b-md border-t px-3 py-1.5 text-[12px] leading-snug",
            status === "failed" ? "border-error/40 bg-error/10 text-error" : "border-warn/40 bg-warn/10 text-warn"
          )}
        >
          {status === "failed" ? <span className="font-mono">{result.error.code}: </span> : ""}
          {preview(result.error.message as never, 140)}
        </div>
      )}
      {!def && (
        <div className="rounded-b-md border-t border-error/40 bg-error/10 px-3 py-1.5 text-[12px] text-error">
          Unresolved. Connect or refresh its service.
        </div>
      )}
    </div>
  );
}

export const FunctionNode = memo(FunctionNodeImpl);
