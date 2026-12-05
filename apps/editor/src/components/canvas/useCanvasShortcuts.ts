import { useEffect } from "react";
import { useReactFlow } from "@xyflow/react";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { useWorkspace } from "../../stores/workspace";
import { saveNow } from "../../lib/workspace-actions";
import { saveFile } from "../../lib/monaco-models";
import { CANVAS_TAB, useEditor } from "../../stores/editor";

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** PRD §8.4 keyboard shortcuts. Must be used inside the ReactFlow provider. */
export function useCanvasShortcuts() {
  const rf = useReactFlow();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "k") {
        e.preventDefault();
        useUi.getState().setPalette(true);
        return;
      }
      if (mod && e.key === "Enter") {
        e.preventDefault();
        void useRuntime.getState().run();
        return;
      }
      const active = useEditor.getState().active;
      if (mod && k === "s") {
        e.preventDefault();
        // Monaco handles its own Ctrl+S when focused; this covers focus elsewhere.
        if (active === CANVAS_TAB) void saveNow();
        else if (!isTyping(e.target)) void saveFile(active);
        return;
      }
      if (isTyping(e.target) || active !== CANVAS_TAB) return;
      const ws = useWorkspace.getState();
      if (mod && k === "z" && e.shiftKey) {
        e.preventDefault();
        ws.redo();
      } else if (mod && k === "z") {
        e.preventDefault();
        ws.undo();
      } else if (mod && k === "y") {
        e.preventDefault();
        ws.redo();
      } else if (mod && k === "c") {
        ws.copy();
      } else if (mod && k === "v") {
        ws.paste();
      } else if (mod && k === "a") {
        e.preventDefault();
        useWorkspace.setState({ nodes: ws.nodes.map((n) => ({ ...n, selected: true })) });
      } else if (!mod && k === "f") {
        void rf.fitView({ padding: 0.15, duration: 300 });
      } else if (e.key === "Escape") {
        ws.selectOnly(null);
        useUi.getState().setPalette(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rf]);
}
