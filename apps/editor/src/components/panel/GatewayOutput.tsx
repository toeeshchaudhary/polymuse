import { useEffect, useRef, useState } from "react";
import { desktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { selectModules, useProject } from "../../stores/project";
import { useUi } from "../../stores/ui";

/** Gateway stdout/stderr for one module, as VS Code's Output channel picker. */
export function GatewayOutput() {
  const modules = useProject(selectModules);
  const selected = useUi((s) => s.outputModule);
  const setSelected = useUi((s) => s.setOutputModule);
  const module = selected && modules.some((m) => m.name === selected) ? selected : modules[0]?.name ?? null;
  const lines = useProject((s) => (module ? s.logs[module] : undefined));
  const setLogs = useProject((s) => s.setLogs);
  const [follow, setFollow] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);

  // Backfill lines that arrived before the renderer subscribed.
  useEffect(() => {
    if (!module || !desktop || lines) return;
    void desktop.gateways.logs(module).then((l) => setLogs(module, l));
  }, [module, lines, setLogs]);

  useEffect(() => {
    const el = scroller.current;
    if (follow && el) el.scrollTop = el.scrollHeight;
  }, [lines?.length, follow]);

  if (!module) return <div className="px-4 py-3 text-[13px] text-muted">No modules in this project yet.</div>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[30px] shrink-0 items-center gap-2 px-3">
        <label className="sr-only" htmlFor="output-module">
          Gateway
        </label>
        <select
          id="output-module"
          value={module}
          onChange={(e) => setSelected(e.target.value)}
          className="h-[22px] rounded-sm border border-border-strong bg-[#313131] px-1.5 text-[12.5px] text-text outline-none focus:border-accent"
        >
          {modules.map((m) => (
            <option key={m.name} value={m.name}>
              {m.name} Gateway
            </option>
          ))}
        </select>
        <label className="ml-auto flex items-center gap-1.5 text-[12.5px] text-muted">
          <input type="checkbox" className="accent-accent" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
        </label>
        <button className="h-[22px] rounded-sm px-2 text-[12.5px] text-muted hover:bg-hover hover:text-text" onClick={() => setLogs(module, [])}>
          Clear
        </button>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 pb-2 font-mono text-[12.5px] leading-[1.55]" role="log" aria-label={`${module} Gateway output`}>
        {(lines ?? []).length === 0 && <div className="text-muted">Nothing logged yet.</div>}
        {(lines ?? []).map((l, i) => (
          <div key={i} className={cx("whitespace-pre-wrap break-words", l.stream === "stderr" ? "text-warn" : l.stream === "system" ? "text-accent-text" : "text-text")}>
            {l.text}
          </div>
        ))}
      </div>
    </div>
  );
}
