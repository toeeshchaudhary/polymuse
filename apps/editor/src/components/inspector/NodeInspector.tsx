import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Play, Trash2 } from "lucide-react";
import { SKIP_CODE, getPath, formatType, type NodeExecutionStatus } from "@polymuse/core";
import { functions, services } from "../../lib/runtime";
import { LANG_COLOR, LANG_LABEL, cx, nodeKindLabel } from "../../lib/ui";
import { useRuntime } from "../../stores/runtime";
import { useWorkspace, type PMEdge, type PMNode } from "../../stores/workspace";
import { OutputView } from "../nodes/OutputView";
import { Visualize } from "../viz/Visualize";
import { StateGlyph, type GlyphState } from "../sidebar/StateGlyph";
import { ParameterEditor } from "./ParameterEditor";
import { ResultViewer } from "./ResultViewer";

const I = { size: 14, strokeWidth: 1.75 };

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

const field =
  "mt-1 h-[26px] w-full rounded-sm border border-border-strong bg-input px-2 font-mono text-[12.5px] text-bright placeholder:text-faint focus:border-accent focus:outline-none disabled:opacity-50";

/** View title row, matching the side bar's SideHeader. */
function Header({ title }: { title: string }) {
  return (
    <div className="flex h-[35px] shrink-0 items-center px-4">
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{title}</h2>
    </div>
  );
}

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-t border-border px-4 py-3">
      <div className="mb-2 flex items-center">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-text">{title}</h3>
        <div className="ml-auto">{right}</div>
      </div>
      {children}
    </section>
  );
}

function Row({ k, v, mono = true }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex gap-3 py-[3px] text-[12.5px]">
      <span className="w-20 shrink-0 text-muted">{k}</span>
      <span className={cx("min-w-0 break-words text-text", mono && "font-mono text-[12px]")}>{v}</span>
    </div>
  );
}

const secondaryBtn = "flex h-[26px] items-center justify-center gap-1.5 rounded-sm bg-input px-3 text-[13px] text-text hover:bg-border-strong disabled:opacity-50";
const primaryBtn = "flex h-[26px] items-center justify-center gap-1.5 rounded-sm bg-accent px-3 text-[13px] text-white hover:bg-accent-hover disabled:opacity-50";

export function Inspector() {
  useRuntime((s) => s.fnTick);
  const nodes = useWorkspace((s) => s.nodes);
  const edges = useWorkspace((s) => s.edges);
  const selNodes = nodes.filter((n) => n.selected);
  const selEdges = edges.filter((e) => e.selected);

  if (selNodes.length === 1) return <NodeInspector node={selNodes[0]} />;
  if (selNodes.length === 0 && selEdges.length === 1) return <EdgeInspector edge={selEdges[0]} />;
  if (selNodes.length > 1) {
    return (
      <div>
        <Header title="Inspector" />
        <div className="px-4">
          <div className="text-[13.5px] text-bright">{selNodes.length} nodes selected</div>
          <div className="mt-3 flex gap-2">
            <button className={primaryBtn} onClick={() => useRuntime.getState().run(selNodes.map((n) => n.id))}>
              <Play {...I} /> Run selected
            </button>
            <button className={cx(secondaryBtn, "hover:text-error")} onClick={() => useWorkspace.getState().deleteSelected()}>
              <Trash2 {...I} /> Delete
            </button>
          </div>
        </div>
      </div>
    );
  }
  return <EmptyInspector />;
}

function EmptyInspector() {
  const name = useWorkspace((s) => s.name);
  const nodes = useWorkspace((s) => s.nodes);
  const results = useRuntime((s) => s.results);
  const byLang = new Map<string, number>();
  for (const n of nodes) {
    const d = functions.resolve(n.data.functionId);
    if (d && d.language !== "native") byLang.set(d.language, (byLang.get(d.language) ?? 0) + 1);
  }
  const ok = Object.values(results).filter((r) => r.status === "success").length;
  const kbd = (k: string) => <kbd className="rounded-sm border border-border-strong bg-slate px-1 font-mono text-[11.5px] text-text">{k}</kbd>;
  return (
    <div className="text-[13px] leading-relaxed text-muted">
      <Header title="Inspector" />
      <div className="px-4">
        <div className="text-[15px] text-bright">{name}</div>
        <div className="mt-3 space-y-1">
          {[...byLang].map(([lang, n]) => (
            <div key={lang} className="flex items-center gap-2 text-[12.5px]">
              <span className="h-2 w-2 rounded-full" style={{ background: LANG_COLOR[lang as keyof typeof LANG_COLOR] }} aria-hidden />
              {LANG_LABEL[lang as keyof typeof LANG_LABEL]} <span className="ml-auto text-text tabular">{n} {n === 1 ? "node" : "nodes"}</span>
            </div>
          ))}
          {Object.keys(results).length > 0 && (
            <div className="pt-1 text-[12.5px]">
              Last run: <span className="text-text tabular">{ok}/{Object.keys(results).length}</span> nodes succeeded
            </div>
          )}
        </div>
        <p className="mt-5">Select a node to inspect its inputs, output, timing and errors. Select an edge to pick a nested field from the upstream result.</p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt>{kbd("Ctrl+Enter")}</dt>
          <dd>Run workflow</dd>
          <dt>{kbd("Ctrl+K")}</dt>
          <dd>Command palette</dd>
          <dt>{kbd("Ctrl+S")}</dt>
          <dd>Save</dd>
          <dt>{kbd("Ctrl+Z")}</dt>
          <dd>Undo (Ctrl+Shift+Z redo)</dd>
          <dt>{kbd("F")}</dt>
          <dd>Fit view</dd>
          <dt>{kbd("Del")}</dt>
          <dd>Delete selection</dd>
        </dl>
      </div>
    </div>
  );
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

/** The stable name apps call this block by. Kept when the block is relabelled or recreated. */
function ApiNameField({ node, onChange }: { node: PMNode; onChange: (key: string | undefined) => void }) {
  const [text, setText] = useState(node.data.key ?? "");
  useEffect(() => setText(node.data.key ?? ""), [node.id, node.data.key]);
  const invalid = text !== "" && !KEY_RE.test(text);
  return (
    <div className="mt-2">
      <label className="text-[12px] text-muted" htmlFor={`key-${node.id}`}>
        API name
      </label>
      <input
        id={`key-${node.id}`}
        className={cx(
          "mt-0.5 h-[26px] w-full rounded-sm border bg-input px-2 font-mono text-[12.5px] text-bright placeholder:text-faint focus:outline-none",
          invalid ? "border-error" : "border-border-strong focus:border-accent"
        )}
        value={text}
        placeholder={node.id}
        aria-invalid={invalid}
        onChange={(e) => {
          const v = e.target.value.trim();
          setText(v);
          if (v === "") onChange(undefined);
          else if (KEY_RE.test(v)) onChange(v);
        }}
      />
      <p className={cx("mt-0.5 text-[11.5px] leading-snug", invalid ? "text-error" : "text-faint")}>
        {invalid ? "Start with a letter or _, then letters, digits, _ or -." : "Apps and the API call this block by this name. Keep it stable; renaming it breaks callers."}
      </p>
    </div>
  );
}

function NodeInspector({ node }: { node: PMNode }) {
  const result = useRuntime((s) => s.results[node.id]);
  const running = useRuntime((s) => s.running);
  const run = useRuntime((s) => s.run);
  const updateNodeData = useWorkspace((s) => s.updateNodeData);
  const def = functions.resolve(node.data.functionId);
  const svc = def ? services.get(def.serviceId) : undefined;
  const [showRaw, setShowRaw] = useState(false);
  const color = def ? LANG_COLOR[def.language] : "#f85149";
  const schemaChanged = !!(def?.schemaFingerprint && node.data.functionVersion && def.schemaFingerprint !== node.data.functionVersion);
  const st = result ? (result.error?.code === SKIP_CODE ? { glyph: "idle" as GlyphState, label: "Branch not taken" } : STATUS[result.status]) : undefined;

  return (
    <div className="pb-8">
      <Header title="Inspector" />
      <div className="px-4 pb-3">
        <div className="flex items-center gap-1.5 text-[12px] text-muted">
          <span className="h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />
          {nodeKindLabel(def)}
          {def && def.invocation !== "local" && <span className="text-faint">· {def.invocation === "graft" ? "Graft" : "MCP"}</span>}
        </div>
        <label className="sr-only" htmlFor={`label-${node.id}`}>
          Node label
        </label>
        <input
          id={`label-${node.id}`}
          className="mt-1 w-full rounded-sm border border-transparent bg-transparent px-1 -mx-1 text-[15px] text-bright hover:border-border-strong focus:border-accent focus:outline-none"
          value={node.data.label ?? ""}
          placeholder={def?.displayName ?? "Unresolved"}
          onChange={(e) => updateNodeData(node.id, { label: e.target.value || undefined }, false)}
        />
        {def?.description && <p className="mt-1 text-[12.5px] leading-snug text-muted">{def.description}</p>}
        {def && (def.role === "input" || def.role === "output" || def.category === "Triggers") && def.remoteName !== "secret" && (
          <ApiNameField node={node} onChange={(key) => updateNodeData(node.id, { key }, false)} />
        )}
        {!def && (
          <p className="mt-2 rounded-sm border border-error/50 bg-error/10 p-2 text-[12.5px] text-error" role="alert">
            <span className="font-mono">{node.data.functionId}</span> is not available. Connect or refresh its service; the node will re-bind automatically.
          </p>
        )}
        {schemaChanged && (
          <div className="mt-2 rounded-sm border border-warn/50 bg-warn/10 p-2 text-[12.5px] text-warn" role="status">
            The function's signature changed since this node was created.
            <button className="ml-2 underline" onClick={() => updateNodeData(node.id, { functionVersion: def!.schemaFingerprint })}>
              Accept new signature
            </button>
          </div>
        )}
        <button
          disabled={running || !def}
          onClick={() => run([node.id])}
          className={cx(primaryBtn, "mt-3 w-full")}
          title="Runs only this node, using upstream results from the last run"
        >
          <Play {...I} /> Run this node
        </button>
      </div>

      {def && (
        <Section title="Function">
          <Row k="Runtime" v={LANG_LABEL[def.language]} mono={false} />
          <Row k="Service" v={svc?.name ?? def.serviceId} />
          <Row k="Callable" v={def.remoteName} />
          <Row k="Via" v={def.invocation === "mcp" ? "Graftcode MCP · tools/call" : def.invocation === "graft" ? "Generated Graft (Hypertube)" : "Polymuse built-in"} mono={false} />
          <Row k="Returns" v={formatType(def.output)} />
        </Section>
      )}

      {def && def.parameters.some((p) => !p.hidden) && (
        <Section title="Parameters">
          <div className="divide-y divide-border">
            {def.parameters
              .filter((p) => !p.hidden)
              .map((p) => (
                <ParameterEditor key={p.name} node={node} param={p} />
              ))}
          </div>
        </Section>
      )}

      <Section
        title="Execution"
        right={
          st && (
            <span className="flex items-center gap-1.5 text-[12px] text-text">
              <StateGlyph state={st.glyph} label={st.label} size={13} />
              {st.label}
            </span>
          )
        }
      >
        {result ? (
          <>
            {result.durationMs !== undefined && <Row k="Duration" v={`${result.durationMs} ms`} />}
            {result.attempts && result.attempts > 1 && <Row k="Attempts" v={result.attempts} />}
            {result.startedAt && <Row k="Started" v={result.startedAt.slice(11, 23)} />}
            <Row k="Run" v={result.runId} />
          </>
        ) : (
          <div className="text-[12.5px] text-muted">Not run yet.</div>
        )}
      </Section>

      {result?.error && (
        <Section title={result.error.code === SKIP_CODE ? "Skipped" : "Error"}>
          <div
            className={cx(
              "rounded-sm border p-2 text-[12.5px] leading-snug",
              result.error.code === SKIP_CODE ? "border-border-strong bg-slate text-muted" : result.status === "blocked" ? "border-warn/50 bg-warn/10 text-warn" : "border-error/50 bg-error/10 text-error"
            )}
          >
            <div className="font-mono font-semibold">{result.error.code === SKIP_CODE ? "Branch not taken" : result.error.code}</div>
            <div className="mt-0.5 whitespace-pre-wrap font-mono text-[12px]">{result.error.message}</div>
          </div>
          {result.error.details !== undefined && (
            <div className="mt-2">
              <ResultViewer value={result.error.details} />
            </div>
          )}
        </Section>
      )}

      {result?.resolvedInputs && Object.keys(result.resolvedInputs).length > 0 && (
        <Section title="Resolved inputs">
          <ResultViewer value={result.resolvedInputs} />
        </Section>
      )}

      {result?.status === "success" && (
        <Section title="Output">
          {def?.role === "output" ? <OutputView def={def} value={result.output} /> : <Visualize value={result.output} prefer="json" renderJson={(v) => <ResultViewer value={v} />} />}
        </Section>
      )}

      {result?.raw !== undefined && (
        <Section
          title="Raw response"
          right={
            <button className="rounded-sm px-1.5 text-[12px] text-accent-text hover:underline" onClick={() => setShowRaw(!showRaw)} aria-expanded={showRaw}>
              {showRaw ? "Hide" : "Show"}
            </button>
          }
        >
          {showRaw ? <ResultViewer value={result.raw} maxDepthOpen={3} /> : <div className="text-[12.5px] text-muted">Untouched transport response, kept for debugging.</div>}
        </Section>
      )}

      <Section title="Config">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[12px] text-muted">
            Timeout (ms)
            <input
              className={field}
              placeholder="15000"
              value={node.data.config.timeoutMs ?? ""}
              onChange={(e) => {
                const n = Number(e.target.value);
                updateNodeData(node.id, { config: { ...node.data.config, timeoutMs: e.target.value && n > 0 ? Math.round(n) : undefined } }, false);
              }}
            />
          </label>
          <label className="text-[12px] text-muted" title={def?.isIdempotent ? "" : "Retries only apply to functions marked idempotent"}>
            Retries {def?.isIdempotent ? "" : "(not idempotent)"}
            <input
              disabled={!def?.isIdempotent}
              className={field}
              placeholder="0"
              value={node.data.config.retryCount ?? ""}
              onChange={(e) => {
                const n = Math.max(0, Math.min(5, Math.round(Number(e.target.value) || 0)));
                updateNodeData(node.id, { config: { ...node.data.config, retryCount: n || undefined } }, false);
              }}
            />
          </label>
        </div>
        <label className="mt-2.5 flex items-center gap-2 text-[12.5px] text-text">
          <input
            type="checkbox"
            className="accent-accent"
            checked={!!node.data.config.disabled}
            onChange={(e) => updateNodeData(node.id, { config: { ...node.data.config, disabled: e.target.checked || undefined } })}
          />
          Disable node (skipped; dependents are blocked)
        </label>
        <div className="mt-2 font-mono text-[11.5px] text-faint">id {node.id}</div>
      </Section>
    </div>
  );
}

function EdgeInspector({ edge }: { edge: PMEdge }) {
  const nodes = useWorkspace((s) => s.nodes);
  const setEdgePath = useWorkspace((s) => s.setEdgePath);
  const upstream = useRuntime((s) => s.results[edge.source]);
  const src = nodes.find((n) => n.id === edge.source);
  const dst = nodes.find((n) => n.id === edge.target);
  const sDef = src ? functions.resolve(src.data.functionId) : undefined;
  const dDef = dst ? functions.resolve(dst.data.functionId) : undefined;
  const path = edge.data?.propertyPath ?? [];
  const [text, setText] = useState(path.join("."));
  const param = dDef?.parameters.find((p) => p.name === edge.targetHandle);
  const picked = upstream?.status === "success" ? getPath(upstream.output, text.split(".").filter(Boolean)) : undefined;

  return (
    <div className="pb-6">
      <Header title="Connection" />
      <div className="px-4 pb-3">
        <div className="flex flex-wrap items-center gap-1.5 text-[13.5px] text-bright">
          {src?.data.label || sDef?.displayName}
          <ArrowRight size={14} strokeWidth={1.75} className="text-muted" aria-label="to" />
          {dst?.data.label || dDef?.displayName}
          <span className="font-mono text-[12.5px] text-muted">.{edge.targetHandle}</span>
        </div>
        <div className="mt-1 flex items-center gap-1.5 font-mono text-[12px] text-muted">
          {sDef ? formatType(sDef.output) : "?"} <ArrowRight size={12} strokeWidth={1.75} aria-label="to" /> {param ? formatType(param.type) : "?"}
        </div>
      </div>
      <Section title="Property path">
        <p className="mb-2 text-[12.5px] text-muted">
          Feed a nested field instead of the whole result, e.g. <span className="font-mono">stats.mean</span> or <span className="font-mono">0</span>.
        </p>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor={`path-${edge.id}`}>
            Property path
          </label>
          <input
            id={`path-${edge.id}`}
            className={cx(field, "mt-0 flex-1")}
            placeholder="(entire result)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && setEdgePath(edge.id, text.split(".").filter(Boolean))}
          />
          <button className={secondaryBtn} onClick={() => setEdgePath(edge.id, text.split(".").filter(Boolean))}>
            Apply
          </button>
        </div>
      </Section>
      {upstream?.status === "success" && (
        <>
          <Section title="Upstream result">
            <ResultViewer value={upstream.output} />
          </Section>
          <Section title="Value passed">
            {picked === undefined ? <div className="text-[12.5px] text-error">Path not found</div> : <ResultViewer value={picked} />}
          </Section>
        </>
      )}
    </div>
  );
}
