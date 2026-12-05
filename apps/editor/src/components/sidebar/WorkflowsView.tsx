import { useEffect, useState } from "react";
import { desktop } from "../../lib/desktop";
import { ChevronDown, ChevronRight, ExternalLink, History, Plus, Rocket, Workflow } from "lucide-react";
import { relativeTime, runLabel, showRun, useRuns } from "../../stores/runs";
import { StateGlyph, type GlyphState } from "./StateGlyph";
import { newWorkflowFile, openWorkflowFile } from "../../lib/project-actions";
import { cx } from "../../lib/ui";
import { useEditor } from "../../stores/editor";
import { useProject } from "../../stores/project";
import { useWorkspace } from "../../stores/workspace";
import { SideHeader, SideIconButton } from "./SideHeader";
import { useDeploy } from "../../stores/deploy";
import { useRuntime } from "../../stores/runtime";
import { cx as clsx } from "../../lib/ui";

export function WorkflowsView() {
  const tree = useProject((s) => s.tree);
  const current = useEditor((s) => s.workflowPath);
  const nodeCount = useWorkspace((s) => s.nodes.length);
  const files = (tree.find((n) => n.type === "dir" && n.name === "workflows")?.children ?? []).filter((n) => n.type === "file" && n.name.endsWith(".json"));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SideHeader title="Workflows">
        <SideIconButton label="New workflow" onClick={() => void newWorkflowFile()}>
          <Plus size={15} strokeWidth={1.75} />
        </SideIconButton>
      </SideHeader>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {files.map((f) => (
          <li key={f.path}>
            <button
              className={cx("flex h-[26px] w-full items-center gap-2 px-4 text-left text-[13px]", f.path === current ? "bg-selected text-bright" : "text-text hover:bg-hover")}
              onClick={() => void openWorkflowFile(f.path)}
              aria-current={f.path === current ? "page" : undefined}
            >
              <Workflow size={14} strokeWidth={1.75} className="shrink-0 text-accent-text" />
              <span className="min-w-0 flex-1 truncate">{f.name.replace(/\.polymuse\.json$|\.json$/, "")}</span>
              {f.path === current && <span className="text-[12px] text-text tabular">{nodeCount} {nodeCount === 1 ? "node" : "nodes"}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="px-3 pb-2">
        <button
          className="flex h-[26px] w-full items-center justify-center gap-1.5 rounded-sm bg-input text-[13px] text-text hover:bg-border-strong"
          onClick={() => void newWorkflowFile()}
        >
          <Plus size={14} strokeWidth={1.75} /> New workflow
        </button>
      </div>
      <RecentRuns />
      <Deployments />
    </div>
  );
}

const RUN_GLYPH: Record<string, GlyphState> = { success: "ok", partial: "warn", failed: "error", cancelled: "idle", running: "busy" };

/** Runs started by apps, routes, schedules and Muse; click one to see its values on the canvas. */
function RecentRuns() {
  const runs = useRuns((s) => s.runs);
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [open]);

  return (
    <div className="mt-1 shrink-0 border-t border-border pt-1.5">
      <button className="flex h-[24px] w-full items-center gap-1 px-3 text-[12px] text-muted hover:text-bright" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <History size={12} strokeWidth={1.9} />
        <span className="flex-1 text-left">Recent runs</span>
        <span className="tabular">{runs.length}</span>
      </button>
      {open && (
        <ul className="max-h-[260px] overflow-y-auto pb-2">
          {runs.length === 0 && (
            <li className="px-4 py-1.5 text-[12px] leading-[1.45] text-muted">Runs started by apps, HTTP routes, schedules and Muse show up here. Click one to see its values on the canvas.</li>
          )}
          {runs.map((r) => (
            <li key={r.id}>
              <button
                className="flex w-full items-center gap-1.5 px-3 py-1 text-left hover:bg-hover"
                onClick={() => void showRun(r)}
                title={r.errors[0]?.message ?? `${r.workflow} · ${r.status}`}
              >
                <StateGlyph state={RUN_GLYPH[r.status] ?? "idle"} label={r.status} size={12} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-text">{r.workflow}</span>
                  <span className="block truncate font-mono text-[11px] text-muted">{runLabel(r)}</span>
                </span>
                <span className="shrink-0 text-right text-[11px] leading-tight text-muted tabular">
                  {relativeTime(r.at)}
                  <br />
                  {r.durationMs} ms
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Everything this deploy server is running: what is live, where, and how to stop it. */
function Deployments() {
  const deployments = useDeploy((s) => s.deployments);
  const refresh = useDeploy((s) => s.refresh);
  const open = useDeploy((s) => s.open);
  const act = useDeploy((s) => s.act);
  const remove = useDeploy((s) => s.remove);
  const notify = useRuntime((s) => s.notify);
  const [openSection, setOpenSection] = useState(false);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mt-1 shrink-0 border-t border-border pt-1.5">
      <button className="flex h-[24px] w-full items-center gap-1 px-3 text-[12px] text-muted hover:text-bright" onClick={() => setOpenSection(!openSection)} aria-expanded={openSection}>
        {openSection ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <Rocket size={12} strokeWidth={1.9} />
        <span className="flex-1 text-left">Deployments</span>
        <span className="tabular">{deployments.length}</span>
      </button>
      {openSection && (
        <ul className="max-h-[240px] overflow-y-auto pb-2">
          {deployments.length === 0 && <li className="px-4 py-1.5 text-[12px] leading-[1.45] text-muted">Nothing deployed yet. Open an app or a workflow and press Deploy.</li>}
          {deployments.map((d) => (
            <li key={d.slug} className="group flex items-center gap-1.5 px-3 py-1">
              <span
                className={clsx("h-[6px] w-[6px] shrink-0 rounded-full", d.status === "live" ? "bg-success" : d.status === "failed" ? "bg-error" : d.status === "building" ? "bg-warn" : "bg-faint")}
                title={d.status}
              />
              <button className="min-w-0 flex-1 truncate text-left text-[12.5px] text-text hover:text-bright" onClick={() => void open({ kind: d.target.kind, name: d.target.name })} title={d.url}>
                {d.slug}
              </button>
              <button className="hidden shrink-0 text-muted hover:text-bright group-hover:block" onClick={() => void desktop?.deploy.open(d.slug)} title="Open in your browser" aria-label={`Open ${d.slug}`}>
                <ExternalLink size={12} />
              </button>
              <button
                className="hidden shrink-0 text-[11px] text-muted hover:text-bright group-hover:block"
                onClick={() => void act(d.slug, d.status === "live" ? "stop" : "restart")}
                title={d.status === "live" ? "Stop it" : "Start it again"}
              >
                {d.status === "live" ? "Stop" : "Start"}
              </button>
              <button
                className="hidden shrink-0 text-[11px] text-muted hover:text-error group-hover:block"
                onClick={() => {
                  if (confirm(`Remove ${d.slug}? Its URL stops working.`)) void remove(d.slug).then(() => notify(`Removed ${d.slug}.`, "success"));
                }}
                title="Remove the deployment"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
