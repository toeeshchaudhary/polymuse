import { useEffect, useMemo, useRef, useState } from "react";
import type { LogLevel } from "@polymuse/core";
import { cx } from "../../lib/ui";
import { useRuntime } from "../../stores/runtime";
import { useWorkspace } from "../../stores/workspace";

const LEVEL_COLOR: Record<LogLevel, string> = {
  debug: "text-faint",
  info: "text-text",
  success: "text-success",
  warn: "text-warn",
  error: "text-error"
};
const LANG_COLOR: Record<string, string> = {
  PYTHON: "text-muted",
  NODEJS: "text-muted",
  JAVA: "text-muted",
  INPUT: "text-muted",
  OUTPUT: "text-muted",
  NATIVE: "text-muted"
};

const sel = "h-[22px] min-w-[72px] max-w-[160px] shrink truncate rounded-sm border border-border-strong bg-[#313131] px-1.5 text-[12.5px] text-text outline-none focus:border-accent";

/** Structured, chronological execution trace (PRD §7.6) with filters. */
export function ExecutionConsole() {
  const logs = useRuntime((s) => s.logs);
  const clear = useRuntime((s) => s.clearLogs);
  const nodes = useWorkspace((s) => s.nodes);
  const selectOnly = useWorkspace((s) => s.selectOnly);
  const [level, setLevel] = useState<"all" | "warn" | "error">("all");
  const [lang, setLang] = useState("all");
  const [node, setNode] = useState("all");
  const [run, setRun] = useState("all");
  const bottom = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  const runs = useMemo(() => [...new Set(logs.map((l) => l.runId).filter((r) => r.startsWith("run_")))].slice(-10), [logs]);
  const langs = useMemo(() => [...new Set(logs.map((l) => l.language).filter(Boolean) as string[])], [logs]);
  const shown = logs.filter(
    (l) =>
      (level === "all" || (level === "warn" ? l.level === "warn" || l.level === "error" : l.level === "error")) &&
      (lang === "all" || l.language === lang) &&
      (node === "all" || l.nodeId === node) &&
      (run === "all" || l.runId === run)
  );

  useEffect(() => {
    if (follow) bottom.current?.scrollIntoView({ block: "end" });
  }, [shown.length, follow]);

  const label = (id: string) => {
    const n = nodes.find((x) => x.id === id);
    return n?.data.label || n?.data.functionId.split("::").pop() || id;
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[30px] min-w-0 shrink-0 items-center gap-1.5 overflow-hidden px-3">
        <select aria-label="Level" className={sel} value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
          <option value="all">All levels</option>
          <option value="warn">Warnings and errors</option>
          <option value="error">Errors</option>
        </select>
        <select aria-label="Language" className={sel} value={lang} onChange={(e) => setLang(e.target.value)}>
          <option value="all">All languages</option>
          {langs.map((l) => <option key={l} value={l}>{l.toLowerCase()}</option>)}
        </select>
        <select aria-label="Node" className={sel} value={node} onChange={(e) => setNode(e.target.value)}>
          <option value="all">All nodes</option>
          {nodes.map((n) => <option key={n.id} value={n.id}>{label(n.id)}</option>)}
        </select>
        <select aria-label="Run" className={sel} value={run} onChange={(e) => setRun(e.target.value)}>
          <option value="all">All runs</option>
          {runs.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <label className="ml-auto flex shrink-0 items-center gap-1.5 text-[12.5px] text-muted">
          <input type="checkbox" className="accent-accent" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
        </label>
        <button className="h-[22px] shrink-0 rounded-sm px-2 text-[12.5px] text-muted hover:bg-hover hover:text-text" onClick={clear}>
          Clear
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2 font-mono text-[12.5px] leading-[1.6]" role="log" aria-label="Run trace">
        {shown.length === 0 && <div className="font-sans text-[13px] text-muted">No output yet. Press Ctrl+Enter to run the workflow.</div>}
        {shown.map((l) => (
          <div key={l.seq} className="flex gap-3 whitespace-pre-wrap text-text">
            <span className="shrink-0 text-faint">[{l.at.slice(11, 23)}]</span>
            <span className={cx("w-14 shrink-0", l.language ? LANG_COLOR[l.language] ?? "text-muted" : "text-faint")}>{l.language ?? ""}</span>
            <span className={cx("min-w-0", l.level === "error" || l.level === "warn" || l.level === "success" ? LEVEL_COLOR[l.level] : undefined, l.nodeId && "cursor-pointer hover:underline")} onClick={() => l.nodeId && selectOnly(l.nodeId)}>
              {l.message}
            </span>
          </div>
        ))}
        <div ref={bottom} />
      </div>
    </div>
  );
}
