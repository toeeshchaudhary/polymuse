import { useEffect, useMemo, useRef, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { Search } from "lucide-react";
import { desktop, isDesktop } from "../../lib/desktop";
import { toggleDiscord } from "../../lib/presence";
import { runApp } from "../../stores/apps";
import { useDeploy } from "../../stores/deploy";
import { functions } from "../../lib/runtime";
import { autoLayout } from "../../lib/layout";
import { closeProject, installGg, newWorkflowFile, openProjectDialog } from "../../lib/project-actions";
import { LANG_COLOR, cx, nodeKindLabel } from "../../lib/ui";
import { TEMPLATES, exportCurrent, newWorkspace, openTemplate, saveNow } from "../../lib/workspace-actions";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { useEditor } from "../../stores/editor";
import { useWorkspace } from "../../stores/workspace";
import { useExtensions } from "../../stores/extensions";

interface Item {
  id: string;
  label: string;
  hint?: string;
  color?: string;
  run: () => void;
}

const report = (p: Promise<unknown> | undefined) =>
  void Promise.resolve(p).catch((e) => useRuntime.getState().notify(e instanceof Error ? e.message : String(e), "error"));

export function CommandPalette() {
  const open = useUi((s) => s.palette);
  const setOpen = useUi((s) => s.setPalette);
  const fnTick = useRuntime((s) => s.fnTick);
  const rf = useReactFlow();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const [appNames, setAppNames] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setQ("");
      setIdx(0);
      void desktop?.apps.available().then(setAppNames).catch(() => setAppNames([]));
    }
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const center = () => {
      const r = document.querySelector(".react-flow")?.getBoundingClientRect();
      return rf.screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 800) / 2, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 });
    };
    const desktopCmds: Item[] = isDesktop
      ? [
          { id: "new-module", label: "New module…", hint: "Ctrl+Shift+N", run: () => useUi.getState().setNewModuleDialog(true) },
          { id: "new-app", label: "New full-stack app…", run: () => useUi.getState().setNewAppDialog(true) },
          { id: "deploy", label: "Deploy…", run: () => void useDeploy.getState().open() },
          { id: "deploy-settings", label: "Deploy: server settings…", run: () => useDeploy.getState().setSettingsOpen(true) },
          ...appNames.map((a) => ({ id: `run-app-${a}`, label: `Run app: ${a}`, run: () => report(runApp(a)) })),
          { id: "open-folder", label: "Open folder…", run: () => report(openProjectDialog()) },
          { id: "new-workflow", label: "New workflow", run: () => report(newWorkflowFile()) },
          {
            id: "extensions-browse",
            label: "Extensions: Browse Open VSX",
            hint: "Ctrl+Shift+X",
            run: () => {
              useUi.getState().showSide("extensions");
              useExtensions.getState().setTab("browse");
            }
          },
          {
            id: "extensions-installed",
            label: "Extensions: Show installed",
            run: () => {
              useUi.getState().showSide("extensions");
              useExtensions.getState().setTab("installed");
            }
          },
          { id: "extensions-vsix", label: "Extensions: Install from VSIX…", run: () => report(useExtensions.getState().installVsix()) },
          { id: "start-all", label: "Start all Gateways", run: () => report(desktop?.gateways.startAll()) },
          { id: "terminal", label: "Toggle terminal", hint: "Ctrl+`", run: () => useUi.getState().setBottomTab("shell") },
          { id: "close-project", label: "Close project (back to Welcome)", run: () => report(closeProject()) },
          { id: "discord", label: "Discord status: turn on or off", run: () => void toggleDiscord("enabled").then((m) => m && useRuntime.getState().notify(m, "info")) },
          { id: "discord-names", label: "Discord status: show or hide project names", run: () => void toggleDiscord("showNames").then((m) => m && useRuntime.getState().notify(m, "info")) },
          { id: "install-gg", label: "Install Graftcode Gateway", run: () => report(installGg()) }
        ]
      : [];
    const cmds: Item[] = [
      { id: "run", label: "Run workflow", hint: "Ctrl+Enter", run: () => void useRuntime.getState().run() },
      { id: "save", label: "Save workflow", hint: "Ctrl+S", run: () => void saveNow() },
      { id: "app", label: "Open workflow as an app", run: () => useUi.getState().setAppView("tab") },
      {
        id: "copy-api",
        label: "Copy this workflow's API call (for a full-stack app)",
        run: () => {
          const ws = useWorkspace.getState();
          const name = (useEditor.getState().workflowPath?.split("/").pop() ?? ws.name).replace(/\.polymuse\.json$/, "");
          const inputs = ws.nodes
            .filter((n) => /::(number|text|array|json|csv)_input$/.test(n.data.functionId))
            .map((n) => `${JSON.stringify(n.id)}: ${JSON.stringify(n.data.parameters.value ?? null)}`)
            .join(", ");
          const snippet = `// In a full-stack app's server (server/workflows.ts):\nconst result = await runWorkflow(${JSON.stringify(name)}, { ${inputs} });\n// From its page: POST /api/workflows/${name}  { "inputs": { ${inputs} } }\n// result.outputs is keyed by output block id.`;
          void navigator.clipboard.writeText(snippet).then(() => useRuntime.getState().notify(`Copied the API call for ${name}.`, "success"));
        }
      },
      ...desktopCmds,
      { id: "connect", label: "Connect MCP service…", run: () => useUi.getState().setConnectDialog(true) },
      {
        id: "layout",
        label: "Auto-layout graph",
        run: () => {
          const s = useWorkspace.getState();
          s.setNodes(autoLayout(s.nodes, s.edges));
          setTimeout(() => rf.fitView({ padding: 0.15, duration: 300 }), 30);
        }
      },
      { id: "fit", label: "Fit canvas", hint: "F", run: () => void rf.fitView({ padding: 0.15, duration: 300 }) },
      { id: "export", label: "Export workflow JSON", run: exportCurrent },
      ...(isDesktop ? [] : [{ id: "new", label: "New workspace", run: () => void newWorkspace() }]),
      { id: "clear", label: "Clear results", run: () => useRuntime.getState().clearResults() },
      { id: "problems", label: "Show problems", run: () => useUi.getState().setBottomTab("problems") },
      ...TEMPLATES.map((t) => ({ id: `tpl-${t.id}`, label: `Template: ${t.name}`, hint: "Template", run: () => void openTemplate(t.id) }))
    ];
    const fns: Item[] = functions.list().map((f) => ({
      id: f.id,
      label: `Add ${f.displayName}`,
      hint: `${nodeKindLabel(f)}${f.invocation !== "local" ? ` · ${f.invocation === "graft" ? "Graft" : "MCP"}` : ""}`,
      color: LANG_COLOR[f.language],
      run: () => {
        const p = center();
        useWorkspace.getState().addNode(f.id, { x: p.x - 115, y: p.y - 40 });
      }
    }));
    const all = [...cmds, ...fns];
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    return all
      .map((i) => ({ i, score: score(`${i.label} ${i.hint ?? ""}`.toLowerCase(), needle) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, fnTick, open, appNames]);

  useEffect(() => {
    list.current?.querySelector(`[data-i="${idx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [idx]);

  if (!open) return null;
  const choose = (i: Item | undefined) => {
    if (!i) return;
    setOpen(false);
    i.run();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[38px]" onMouseDown={() => setOpen(false)}>
      <div
        role="dialog"
        aria-label="Command palette"
        className="w-[600px] max-w-[92vw] overflow-hidden rounded-md border border-border-strong bg-elevated shadow-[0_16px_48px_rgba(0,0,0,0.55)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="p-1.5">
          <div className="flex h-[28px] items-center gap-2 rounded-sm border border-accent bg-input px-2">
            <Search size={14} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls="palette-list"
              aria-activedescendant={items[idx] ? `palette-${idx}` : undefined}
              aria-label="Command or function"
              className="h-full w-full bg-transparent text-[13px] text-bright placeholder:text-muted focus:outline-none"
              placeholder="Type a command or function name"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setIdx((i) => Math.min(items.length - 1, i + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setIdx((i) => Math.max(0, i - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  choose(items[idx]);
                } else if (e.key === "Escape") setOpen(false);
              }}
            />
          </div>
        </div>
        <div ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto pb-1.5">
          {items.map((it, i) => (
            <div
              key={it.id}
              id={`palette-${i}`}
              data-i={i}
              role="option"
              aria-selected={i === idx}
              className={cx("mx-1.5 flex h-[24px] cursor-pointer items-center gap-2 rounded-sm px-2 text-[13px]", i === idx ? "bg-selected text-bright" : "text-text")}
              onMouseEnter={() => setIdx(i)}
              onClick={() => choose(it)}
            >
              {it.color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: it.color }} aria-hidden />}
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              {it.hint && <span className="shrink-0 text-[12px] text-muted">{it.hint}</span>}
            </div>
          ))}
          {items.length === 0 && <div className="px-3.5 py-1.5 text-[13px] text-muted">No matching commands or functions</div>}
        </div>
      </div>
    </div>
  );
}

function score(hay: string, needle: string): number {
  if (hay.includes(needle)) return 100 - hay.indexOf(needle);
  let h = 0;
  for (const c of needle) {
    h = hay.indexOf(c, h);
    if (h < 0) return 0;
    h++;
  }
  return 1;
}
