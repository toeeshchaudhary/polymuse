import { create } from "zustand";

/** The workflow canvas is always the first tab; files open beside it. */
export const CANVAS_TAB = "canvas";

export interface FileTab {
  path: string;
  dirty: boolean;
  /** A preview tab (single click) is replaced by the next preview, like VS Code. */
  preview: boolean;
}

interface EditorState {
  tabs: FileTab[];
  active: string;
  /** Project-relative path of the workflow shown on the canvas (desktop). */
  workflowPath: string | null;
  open: (path: string, opts?: { preview?: boolean }) => void;
  pin: (path: string) => void;
  close: (id: string) => void;
  activate: (id: string) => void;
  setDirty: (path: string, dirty: boolean) => void;
  rename: (from: string, to: string) => void;
  setWorkflowPath: (p: string | null) => void;
  reset: () => void;
}

export const useEditor = create<EditorState>((set, get) => ({
  tabs: [],
  active: CANVAS_TAB,
  workflowPath: null,
  open: (path, opts) => {
    const { tabs } = get();
    const existing = tabs.find((t) => t.path === path);
    if (existing) {
      set({ active: path, tabs: opts?.preview ? tabs : tabs.map((t) => (t.path === path ? { ...t, preview: false } : t)) });
      return;
    }
    const preview = !!opts?.preview;
    const keep = preview ? tabs.filter((t) => !t.preview || t.dirty) : tabs;
    set({ tabs: [...keep, { path, dirty: false, preview }], active: path });
  },
  pin: (path) => set((s) => ({ tabs: s.tabs.map((t) => (t.path === path ? { ...t, preview: false } : t)) })),
  close: (id) =>
    set((s) => {
      if (id === CANVAS_TAB) return s;
      const i = s.tabs.findIndex((t) => t.path === id);
      const tabs = s.tabs.filter((t) => t.path !== id);
      const active = s.active === id ? (tabs[i]?.path ?? tabs[i - 1]?.path ?? CANVAS_TAB) : s.active;
      return { tabs, active };
    }),
  activate: (active) => set({ active }),
  setDirty: (path, dirty) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.path === path ? { ...t, dirty, preview: dirty ? false : t.preview } : t)) })),
  rename: (from, to) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === from ? { ...t, path: to } : t.path.startsWith(from + "/") ? { ...t, path: to + t.path.slice(from.length) } : t)),
      active: s.active === from ? to : s.active
    })),
  setWorkflowPath: (workflowPath) => set({ workflowPath }),
  reset: () => set({ tabs: [], active: CANVAS_TAB, workflowPath: null })
}));
