import { useEffect, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { EditorArea } from "./components/editor/EditorArea";
import { WorkflowAppView } from "./components/app/WorkflowAppView";
import { Inspector } from "./components/inspector/NodeInspector";
import { CommandPalette } from "./components/layout/CommandPalette";
import { BottomPanel } from "./components/panel/BottomPanel";
import { ActivityBar } from "./components/shell/ActivityBar";
import { Resizer } from "./components/shell/Resizer";
import { StatusBar } from "./components/shell/StatusBar";
import { TitleBar } from "./components/shell/TitleBar";
import { Welcome } from "./components/shell/Welcome";
import { ConnectionDialog } from "./components/sidebar/ConnectionDialog";
import { FileExplorer } from "./components/sidebar/FileExplorer";
import { GatewaysView } from "./components/sidebar/GatewaysView";
import { NewModuleDialog } from "./components/sidebar/NewModuleDialog";
import { NewAppDialog } from "./components/app/NewAppDialog";
import { DeployDialog } from "./components/deploy/DeployDialog";
import { NodeLibrary } from "./components/sidebar/NodeLibrary";
import { WorkflowsView } from "./components/sidebar/WorkflowsView";
import { MusePanel } from "./components/muse/MusePanel";
import { ExtensionsView } from "./components/extensions/ExtensionsView";
import { MuseReview } from "./components/muse/MuseReview";
import { isDesktop } from "./lib/desktop";
import { bootstrap } from "./lib/workspace-actions";
import { cx } from "./lib/ui";
import { CANVAS_TAB, useEditor } from "./stores/editor";
import { useProject } from "./stores/project";
import { useRuntime } from "./stores/runtime";
import { useUi, type SideView } from "./stores/ui";
import { wireDeploy } from "./stores/deploy";

function Toast() {
  const toast = useRuntime((s) => s.toast);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), toast.level === "error" ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast || !visible) return null;
  return (
    <div
      role={toast.level === "error" ? "alert" : "status"}
      className={cx(
        "fixed bottom-9 right-3 z-50 max-w-[440px] rounded border bg-elevated px-3.5 py-2.5 text-[13px] leading-[1.45] shadow-[0_8px_24px_rgba(0,0,0,0.5)]",
        toast.level === "error" ? "border-error/60 text-text" : toast.level === "success" ? "border-success/50 text-text" : "border-border-strong text-text"
      )}
    >
      {toast.level === "error" && <span className="mr-1.5 font-semibold text-error">Error</span>}
      {toast.message}
    </div>
  );
}

function SideBar({ view }: { view: SideView }) {
  switch (view) {
    case "explorer":
      return <FileExplorer />;
    case "workflows":
      return <WorkflowsView />;
    case "functions":
      return <NodeLibrary />;
    case "muse":
      return <MusePanel />;
    case "extensions":
      return <ExtensionsView />;
    default:
      return <GatewaysView />;
  }
}

const noProjectNow = () => isDesktop && !useProject.getState().project;

/** App-level shortcuts that work everywhere (canvas shortcuts live in useCanvasShortcuts). */
function useShellShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const ui = useUi.getState();
      const k = e.key.toLowerCase();
      if (e.shiftKey) {
        const map: Record<string, SideView> = { e: "explorer", g: "services", f: "functions", w: "workflows", x: "extensions", a: "muse" };
        const v = map[k];
        if (v && (isDesktop || v === "services" || v === "functions") && !(v === "muse" && noProjectNow())) {
          e.preventDefault();
          if (ui.sideView === v && ui.sideOpen) return; // shortcut shows; clicking toggles
          ui.showSide(v);
          return;
        }
        if (k === "n" && isDesktop) {
          e.preventDefault();
          ui.setNewModuleDialog(true);
        }
        return;
      }
      if (k === "b") {
        e.preventDefault();
        ui.toggleSide();
      } else if (k === "j") {
        e.preventDefault();
        ui.toggleBottom();
      } else if (e.key === "`" && isDesktop) {
        e.preventDefault();
        if (ui.bottomTab === "shell" && ui.bottomOpen) ui.toggleBottom();
        else ui.setBottomTab("shell");
      } else if (k === "i" && e.altKey) {
        e.preventDefault();
        ui.toggleInspector();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function App() {
  useEffect(() => {
    wireDeploy();
    void bootstrap();
  }, []);
  useShellShortcuts();

  const project = useProject((s) => s.project);
  const ui = useUi();
  const active = useEditor((s) => s.active);
  const view: SideView = !isDesktop && (ui.sideView === "explorer" || ui.sideView === "workflows" || ui.sideView === "muse") ? "services" : ui.sideView;
  const noProject = isDesktop && project === null;
  const loading = isDesktop && project === undefined;
  const showInspector = ui.inspectorOpen && active === CANVAS_TAB && !noProject && !ui.appView;

  return (
    <ReactFlowProvider>
      <div className="flex h-full flex-col bg-obsidian text-text">
        <TitleBar />
        {loading ? (
          <div className="flex-1" aria-busy="true" />
        ) : ui.appView === "full" && !noProject ? (
          <main className="min-h-0 flex-1" aria-label="App">
            <WorkflowAppView />
          </main>
        ) : ui.museFocus && isDesktop ? (
          <main className="min-h-0 flex-1 bg-panel px-6" aria-label="Muse">
            <MusePanel variant="focus" />
          </main>
        ) : noProject ? (
          <div className="min-h-0 flex-1">
            <Welcome />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1">
            <ActivityBar />
            {ui.sideOpen && (
              <>
                <aside className="flex shrink-0 flex-col bg-panel" style={{ width: ui.sideWidth }} aria-label="Side bar">
                  <SideBar view={view} />
                </aside>
                <Resizer axis="x" value={ui.sideWidth} onResize={ui.setSideWidth} label="Resize side bar" />
              </>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <main className="min-h-0 flex-1" aria-label="Editor">
                <EditorArea />
              </main>
              {ui.bottomOpen ? (
                <>
                  <Resizer axis="y" value={ui.bottomHeight} onResize={ui.setBottomHeight} invert label="Resize panel" />
                  <div className="shrink-0" style={{ height: ui.bottomHeight }}>
                    <BottomPanel />
                  </div>
                </>
              ) : (
                <div className="shrink-0 border-t border-border">
                  <BottomPanel />
                </div>
              )}
            </div>
            {showInspector && (
              <>
                <Resizer axis="x" value={ui.inspectorWidth} onResize={ui.setInspectorWidth} invert label="Resize inspector" />
                <aside className="shrink-0 overflow-y-auto bg-panel" style={{ width: ui.inspectorWidth }} aria-label="Inspector">
                  <Inspector />
                </aside>
              </>
            )}
          </div>
        )}
        <StatusBar />
      </div>
      <ConnectionDialog />
      <NewModuleDialog />
      <NewAppDialog />
      <DeployDialog />
      <CommandPalette />
      {isDesktop && <MuseReview />}
      <Toast />
    </ReactFlowProvider>
  );
}
