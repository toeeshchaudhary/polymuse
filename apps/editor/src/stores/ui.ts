import { create } from "zustand";
import { persist } from "zustand/middleware";

/** "terminal" is the run trace (kept for e2e compatibility); "shell" is the real terminal. */
export type BottomTab = "terminal" | "problems" | "output" | "shell";
export type SideView = "explorer" | "services" | "functions" | "workflows" | "extensions" | "muse";

interface UiState {
  palette: boolean;
  connectDialog: boolean;
  newModuleDialog: boolean;
  bottomTab: BottomTab;
  bottomOpen: boolean;
  bottomHeight: number;
  sideView: SideView;
  sideOpen: boolean;
  sideWidth: number;
  inspectorOpen: boolean;
  inspectorWidth: number;
  /** Module whose Gateway log the Output panel shows. */
  outputModule: string | null;
  /** Muse fills the window (the "just describe it" view); the IDE is one click away. */
  museFocus: boolean;
  setMuseFocus: (v: boolean) => void;
  /**
   * The open workflow shown as an app (a form, Run and its outputs) instead of the canvas.
   * "full" also hides the IDE around it, for using or demoing the app.
   */
  appView: false | "tab" | "full";
  setAppView: (v: false | "tab" | "full") => void;
  /** Bumped when Muse puts a workflow on the canvas; the canvas plays the insertion animation. Not persisted. */
  insertAt: number;
  playInsert: () => void;
  setPalette: (v: boolean) => void;
  setConnectDialog: (v: boolean) => void;
  setNewModuleDialog: (v: boolean) => void;
  newAppDialog: boolean;
  setNewAppDialog: (v: boolean) => void;
  setBottomTab: (t: BottomTab) => void;
  toggleBottom: () => void;
  setBottomHeight: (h: number) => void;
  /** Clicking the active view collapses the side bar, like VS Code. */
  showSide: (v: SideView) => void;
  toggleSide: () => void;
  setSideWidth: (w: number) => void;
  toggleInspector: () => void;
  setInspectorWidth: (w: number) => void;
  setOutputModule: (m: string | null) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      palette: false,
      connectDialog: false,
      newModuleDialog: false,
      bottomTab: "terminal",
      bottomOpen: true,
      bottomHeight: 240,
      sideView: "explorer",
      sideOpen: true,
      sideWidth: 272,
      inspectorOpen: true,
      inspectorWidth: 340,
      outputModule: null,
      museFocus: false,
      appView: false,
      insertAt: 0,
      playInsert: () => set({ insertAt: Date.now() }),
      setAppView: (appView) => set(appView ? { appView, museFocus: false } : { appView }),
      setMuseFocus: (museFocus) => set(museFocus ? { museFocus } : { museFocus, sideView: "muse", sideOpen: true }),
      setPalette: (palette) => set({ palette }),
      setConnectDialog: (connectDialog) => set({ connectDialog }),
      setNewModuleDialog: (newModuleDialog) => set({ newModuleDialog }),
      newAppDialog: false,
      setNewAppDialog: (newAppDialog) => set({ newAppDialog }),
      setBottomTab: (bottomTab) => set({ bottomTab, bottomOpen: true }),
      toggleBottom: () => set((s) => ({ bottomOpen: !s.bottomOpen })),
      setBottomHeight: (h) => set({ bottomHeight: clamp(h, 120, 640) }),
      showSide: (v) => set((s) => (s.sideView === v && s.sideOpen ? { sideOpen: false } : { sideView: v, sideOpen: true })),
      toggleSide: () => set((s) => ({ sideOpen: !s.sideOpen })),
      setSideWidth: (w) => set({ sideWidth: clamp(w, 200, 520) }),
      toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
      setInspectorWidth: (w) => set({ inspectorWidth: clamp(w, 260, 560) }),
      setOutputModule: (outputModule) => set({ outputModule })
    }),
    {
      name: "polymuse.ui",
      partialize: (s) => ({
        bottomTab: s.bottomTab,
        bottomOpen: s.bottomOpen,
        bottomHeight: s.bottomHeight,
        sideView: s.sideView,
        sideOpen: s.sideOpen,
        sideWidth: s.sideWidth,
        inspectorOpen: s.inspectorOpen,
        inspectorWidth: s.inspectorWidth
      })
    }
  )
);
