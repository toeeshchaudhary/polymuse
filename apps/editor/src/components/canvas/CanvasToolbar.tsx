import type { ReactNode } from "react";
import { Panel, useReactFlow } from "@xyflow/react";
import { AppWindow, LayoutGrid, Maximize, Play, Redo2, Square, Undo2 } from "lucide-react";
import { useUi } from "../../stores/ui";
import { autoLayout } from "../../lib/layout";
import { useRuntime } from "../../stores/runtime";
import { useWorkspace } from "../../stores/workspace";

const I = { size: 15, strokeWidth: 1.75 };

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button className="flex h-[26px] w-[26px] items-center justify-center rounded-sm text-muted hover:bg-hover hover:text-bright" title={label} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

export function CanvasToolbar() {
  const rf = useReactFlow();
  const running = useRuntime((s) => s.running);
  const count = useWorkspace((s) => s.nodes.length);
  const edges = useWorkspace((s) => s.edges.length);

  return (
    <Panel position="top-left">
      <div className="flex items-center gap-0.5 rounded-md border border-border-strong bg-panel p-1 shadow-[0_4px_14px_rgba(0,0,0,0.35)]" role="toolbar" aria-label="Canvas">
        {running ? (
          <button
            className="flex h-[26px] items-center gap-1.5 rounded-sm bg-[#313131] px-2.5 text-[13px] text-bright hover:bg-[#3c3c3c]"
            title="Stop the run"
            onClick={() => useRuntime.getState().cancel()}
          >
            <Square {...I} size={13} /> Stop
          </button>
        ) : (
          <button
            className="flex h-[26px] items-center gap-1.5 rounded-sm bg-accent px-2.5 text-[13px] text-white hover:bg-accent-hover"
            title="Run workflow (Ctrl+Enter)"
            onClick={() => void useRuntime.getState().run()}
          >
            <Play {...I} size={13} /> Run
          </button>
        )}
        <span className="mx-1 h-4 w-px bg-border-strong" aria-hidden />
        <ToolButton
          label="Automatic layout"
          onClick={() => {
            const s = useWorkspace.getState();
            s.setNodes(autoLayout(s.nodes, s.edges));
            setTimeout(() => rf.fitView({ padding: 0.15, duration: 300 }), 30);
          }}
        >
          <LayoutGrid {...I} />
        </ToolButton>
        <ToolButton label="Fit view (F)" onClick={() => void rf.fitView({ padding: 0.15, duration: 300 })}>
          <Maximize {...I} />
        </ToolButton>
        <ToolButton label="Undo (Ctrl+Z)" onClick={() => useWorkspace.getState().undo()}>
          <Undo2 {...I} />
        </ToolButton>
        <ToolButton label="Redo (Ctrl+Shift+Z)" onClick={() => useWorkspace.getState().redo()}>
          <Redo2 {...I} />
        </ToolButton>
        <span className="px-2 text-[12px] text-muted tabular">
          {count} nodes · {edges} edges
        </span>
        <span className="mx-1 h-4 w-px bg-border-strong" aria-hidden />
        <button
          className="flex h-[26px] items-center gap-1.5 rounded-sm px-2 text-[13px] text-text hover:bg-hover hover:text-bright"
          title="Use this workflow as an app: a form, Run and the results"
          onClick={() => useUi.getState().setAppView("tab")}
        >
          <AppWindow {...I} /> App
        </button>
      </div>
    </Panel>
  );
}
