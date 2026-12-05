import { lazy, Suspense, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { ExecutionConsole } from "../console/ExecutionConsole";
import { ProblemsPanel, useProblems } from "../console/ProblemsPanel";
import { isDesktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { useUi, type BottomTab } from "../../stores/ui";
import { GatewayOutput } from "./GatewayOutput";

const ShellTerminal = lazy(() => import("./ShellTerminal").then((m) => ({ default: m.ShellTerminal })));

const I = { size: 15, strokeWidth: 1.75 };

export function BottomPanel() {
  const tab = useUi((s) => s.bottomTab);
  const open = useUi((s) => s.bottomOpen);
  const setTab = useUi((s) => s.setBottomTab);
  const toggle = useUi((s) => s.toggleBottom);
  const problems = useProblems().problems.filter((p) => p.severity !== "info" && !(p.code === "CYCLE" && !p.nodeId)).length;
  // Mount the terminal on first use, then keep it alive (hidden) so the shell persists.
  const [shellMounted, setShellMounted] = useState(tab === "shell");
  if (tab === "shell" && open && !shellMounted) setShellMounted(true);

  const tabs: { id: BottomTab; label: string; badge?: ReactNode; desktopOnly?: boolean }[] = [
    { id: "problems", label: "Problems", badge: problems > 0 ? problems : undefined },
    { id: "output", label: "Output", desktopOnly: true },
    { id: "terminal", label: "Run trace" },
    { id: "shell", label: "Terminal", desktopOnly: true }
  ];

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-panel" aria-label="Panel">
      <div role="tablist" aria-label="Panel views" className="flex h-[35px] shrink-0 items-center gap-1 pl-3 pr-2">
        {tabs
          .filter((t) => isDesktop || !t.desktopOnly)
          .map((t) => {
            const on = tab === t.id && open;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                className={cx("relative flex h-full items-center gap-1.5 px-2 text-[11.5px] uppercase tracking-[0.04em]", on ? "text-bright" : "text-muted hover:text-text")}
                onClick={() => (on ? toggle() : setTab(t.id))}
              >
                {t.label}
                {t.badge !== undefined && (
                  <span className="min-w-[18px] rounded-full bg-[#4d4d4d] px-1.5 text-center text-[11px] normal-case tracking-normal text-bright tabular" aria-label={`${t.badge} problems`}>
                    {t.badge}
                  </span>
                )}
                {on && <span className="absolute inset-x-2 bottom-1 h-px bg-accent-text" aria-hidden />}
              </button>
            );
          })}
        <div className="flex-1" />
        <button className="flex h-[22px] w-[22px] items-center justify-center rounded text-muted hover:bg-hover hover:text-bright" title={open ? "Collapse panel (Ctrl+J)" : "Expand panel (Ctrl+J)"} aria-label={open ? "Collapse panel" : "Expand panel"} onClick={toggle}>
          {open ? <ChevronDown {...I} /> : <ChevronUp {...I} />}
        </button>
        {open && (
          <button className="flex h-[22px] w-[22px] items-center justify-center rounded text-muted hover:bg-hover hover:text-bright" title="Close panel" aria-label="Close panel" onClick={toggle}>
            <X {...I} />
          </button>
        )}
      </div>
      {open && (
        <div className="relative min-h-0 flex-1" role="tabpanel">
          {tab === "terminal" && <ExecutionConsole />}
          {tab === "problems" && <ProblemsPanel />}
          {tab === "output" && isDesktop && <GatewayOutput />}
          {isDesktop && shellMounted && (
            <div className={cx("absolute inset-0", tab !== "shell" && "invisible")}>
              <Suspense fallback={null}>
                <ShellTerminal visible={tab === "shell"} />
              </Suspense>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
