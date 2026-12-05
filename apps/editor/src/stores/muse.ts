import { create } from "zustand";
import type { MuseContext, MuseItem, MuseSettings, MuseUsage } from "@polymuse/ide-protocol";
import { desktop } from "../lib/desktop";
import { useRuntime } from "./runtime";
import { useEditor } from "./editor";
import { useWorkspace } from "./workspace";

interface MuseState {
  items: MuseItem[];
  busy: boolean;
  settings: MuseSettings | null;
  usage: MuseUsage;
  /** Settings form open (also forced open while Muse isn't configured). */
  showSettings: boolean;
  /** The turn whose changes the review dialog shows. */
  reviewTurn: string | null;
  setShowSettings: (v: boolean) => void;
  setSettings: (s: MuseSettings) => void;
  setReviewTurn: (t: string | null) => void;
  reload: () => Promise<void>;
}

const NO_USAGE: MuseUsage = { promptTokens: 0, completionTokens: 0, estimated: false };

export const useMuse = create<MuseState>()((set) => ({
  items: [],
  busy: false,
  settings: null,
  usage: NO_USAGE,
  showSettings: false,
  reviewTurn: null,
  setShowSettings: (showSettings) => set({ showSettings }),
  setSettings: (settings) => set({ settings }),
  setReviewTurn: (reviewTurn) => set({ reviewTurn }),
  reload: async () => {
    if (!desktop) return;
    const [h, s] = await Promise.all([desktop.muse.history(), desktop.muse.settings()]);
    set({ items: h.items, busy: h.busy, usage: h.usage ?? NO_USAGE, settings: s });
  }
}));

export const museConfigured = (s: MuseSettings | null) => !!s && !!s.baseUrl && !!s.model;

/** "12.4k tokens" style. */
export function formatTokens(u: MuseUsage) {
  const n = u.promptTokens + u.completionTokens;
  const s = n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  return `${u.estimated ? "~" : ""}${s} tokens`;
}

let wired = false;
/** Subscribe once to the main process's transcript stream. */
export function wireMuse() {
  if (wired || !desktop) return;
  wired = true;
  desktop.muse.onItem((item) =>
    useMuse.setState((st) => {
      const i = st.items.findIndex((x) => x.id === item.id);
      if (i < 0) return { items: [...st.items, item] };
      const items = st.items.slice();
      items[i] = item;
      return { items };
    })
  );
  desktop.muse.onBusy((busy) => useMuse.setState({ busy }));
  desktop.muse.onUsage((usage) => useMuse.setState({ usage }));
  desktop.muse.onOpen((target) => {
    void (async () => {
      try {
        if (target.kind === "preview") {
          const { openPreview } = await import("./apps");
          openPreview(target.path, target.url);
        } else if (target.kind === "workflow") {
          const { openWorkflowFile } = await import("../lib/project-actions");
          await openWorkflowFile(target.path);
          const { useUi } = await import("./ui");
          if (target.app) {
            useUi.getState().setAppView("tab");
            // The headless proof run doesn't fill the canvas; run here so the app shows results.
            setTimeout(() => void useRuntime.getState().run(), 50);
          } else {
            if (useUi.getState().appView) useUi.getState().setAppView(false);
            useUi.getState().playInsert();
          }
        } else {
          const { openFileTab } = await import("../lib/monaco-models");
          await openFileTab(target.path);
        }
      } catch (e) {
        useRuntime.getState().notify(`Could not open ${target.path}: ${e instanceof Error ? e.message : e}`, "error");
      }
    })();
  });
  void useMuse.getState().reload();
}

/** What Muse should know the user is looking at: the open workflow and the selected blocks. */
export function museContext(): MuseContext {
  const workflow = useEditor.getState().workflowPath ?? null;
  const selected = workflow
    ? useWorkspace
        .getState()
        .nodes.filter((n) => n.selected)
        .map((n) => ({ id: n.id, ...(n.data.label ? { label: n.data.label } : {}), functionId: n.data.functionId }))
    : [];
  return { workflow, selected };
}

/** Send a prompt to Muse from anywhere (Welcome screen, panel). Saves the canvas first so Muse never reads a stale file. */
export async function askMuse(text: string) {
  if (!desktop) return;
  wireMuse();
  try {
    const ws = useWorkspace.getState();
    if (useEditor.getState().workflowPath && ws.revision !== ws.savedRevision) {
      const { saveNow } = await import("../lib/workspace-actions");
      await saveNow();
    }
  } catch {
    /* nothing open to save */
  }
  await desktop.muse.send(text, museContext());
}
