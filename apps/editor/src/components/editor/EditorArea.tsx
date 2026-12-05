import { lazy, Suspense } from "react";
import { AppWindow, FileCode2, Workflow, X } from "lucide-react";
import { AppPreview } from "../app/AppPreview";
import { isPreviewTab, previewApp } from "../../stores/apps";
import { WorkflowCanvas } from "../canvas/WorkflowCanvas";
import { WorkflowAppView } from "../app/WorkflowAppView";
import { useUi } from "../../stores/ui";
import { disposeModel, saveFile } from "../../lib/monaco-models";
import { cx } from "../../lib/ui";
import { CANVAS_TAB, useEditor } from "../../stores/editor";
import { useWorkspace } from "../../stores/workspace";
import { useRuntime } from "../../stores/runtime";

const CodeEditor = lazy(() => import("./CodeEditor").then((m) => ({ default: m.CodeEditor })));

export function EditorArea() {
  const tabs = useEditor((s) => s.tabs);
  const active = useEditor((s) => s.active);
  const appView = useUi((s) => s.appView);
  const activate = useEditor((s) => s.activate);
  const close = useEditor((s) => s.close);
  const pin = useEditor((s) => s.pin);
  const name = useWorkspace((s) => s.name);
  const dirtyCanvas = useWorkspace((s) => s.revision !== s.savedRevision);
  const notify = useRuntime((s) => s.notify);

  const closeTab = async (path: string) => {
    const t = useEditor.getState().tabs.find((x) => x.path === path);
    if (t?.dirty) {
      const save = window.confirm(`Save changes to ${path.split("/").pop()} before closing?`);
      if (save) await saveFile(path);
    }
    close(path);
    if (!isPreviewTab(path)) disposeModel(path);
  };

  const tabCls = (on: boolean) =>
    cx(
      "group relative flex h-[35px] shrink-0 items-center gap-1.5 border-r border-border pl-3 pr-1.5 text-[13px]",
      on ? "bg-obsidian text-bright" : "bg-panel text-muted hover:text-text"
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {(
        <div role="tablist" aria-label="Open editors" className="flex h-[35px] shrink-0 overflow-x-auto overflow-y-hidden border-b border-border bg-panel [scrollbar-width:none]">
          <div role="tab" aria-selected={active === CANVAS_TAB} tabIndex={0} className={tabCls(active === CANVAS_TAB)} onClick={() => activate(CANVAS_TAB)} onKeyDown={(e) => e.key === "Enter" && activate(CANVAS_TAB)}>
            {active === CANVAS_TAB && <span className="absolute inset-x-0 top-0 h-px bg-accent" aria-hidden />}
            <Workflow size={14} strokeWidth={1.75} className="text-muted" />
            <span className="max-w-[200px] truncate">{name}</span>
            <span className="flex h-5 w-5 items-center justify-center">{dirtyCanvas && <span className="h-2 w-2 rounded-full bg-text" aria-label="Unsaved" />}</span>
          </div>
          {tabs.map((t) => {
            const on = active === t.path;
            return (
              <div
                key={t.path}
                role="tab"
                aria-selected={on}
                tabIndex={0}
                title={t.path}
                className={tabCls(on)}
                onClick={() => activate(t.path)}
                onDoubleClick={() => pin(t.path)}
                onAuxClick={(e) => e.button === 1 && void closeTab(t.path)}
                onKeyDown={(e) => e.key === "Enter" && activate(t.path)}
              >
                {on && <span className="absolute inset-x-0 top-0 h-px bg-accent" aria-hidden />}
                {isPreviewTab(t.path) ? <AppWindow size={14} strokeWidth={1.75} className="text-muted" /> : <FileCode2 size={14} strokeWidth={1.75} className="text-muted" />}
                <span className={cx("max-w-[200px] truncate", t.preview && "italic")}>{isPreviewTab(t.path) ? `${previewApp(t.path)} · Preview` : t.path.split("/").pop()}</span>
                <button
                  className={cx(
                    "flex h-5 w-5 items-center justify-center rounded hover:bg-hover",
                    !t.dirty && !on && "opacity-0 group-hover:opacity-100 focus:opacity-100"
                  )}
                  aria-label={t.dirty ? `Close ${t.path} (unsaved)` : `Close ${t.path}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTab(t.path).catch((err) => notify(String(err), "error"));
                  }}
                >
                  {t.dirty ? (
                    <>
                      <span className="h-2 w-2 rounded-full bg-text group-hover:hidden" />
                      <X size={14} strokeWidth={1.75} className="hidden group-hover:block" />
                    </>
                  ) : (
                    <X size={14} strokeWidth={1.75} />
                  )}
                </button>
              </div>
            );
          })}
          <div className="flex-1" />
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {/* The canvas stays mounted so React Flow keeps viewport and selection across tab switches. */}
        <div className={cx("absolute inset-0", active !== CANVAS_TAB && "invisible")} aria-hidden={active !== CANVAS_TAB}>
          <WorkflowCanvas />
        </div>
        {active === CANVAS_TAB && appView === "tab" && (
          <div className="absolute inset-0">
            <WorkflowAppView />
          </div>
        )}
        {isPreviewTab(active) && (
          <div className="absolute inset-0">
            <AppPreview key={active} app={previewApp(active)} />
          </div>
        )}
        {active !== CANVAS_TAB && !isPreviewTab(active) && (
          <div className="absolute inset-0 bg-obsidian">
            <Suspense fallback={<div className="flex h-full items-center justify-center text-[13px] text-muted">Loading editor…</div>}>
              <CodeEditor path={active} />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}
