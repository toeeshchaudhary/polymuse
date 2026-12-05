import { create } from "zustand";
import type { FileNode, GatewayLogLine, GatewayState, GgInfo, LanguageInfo, ModuleManifest, ProjectInfo } from "@polymuse/ide-protocol";

const LOG_LIMIT = 3000;

interface ProjectState {
  /** undefined = not loaded yet; null = no project open (welcome screen). */
  project: ProjectInfo | null | undefined;
  tree: FileNode[];
  gateways: Record<string, GatewayState>;
  logs: Record<string, GatewayLogLine[]>;
  languages: LanguageInfo[];
  gg: GgInfo | null;
  ggInstalling: string | null;
  recent: string[];
  setProject: (p: ProjectInfo | null) => void;
  setTree: (t: FileNode[]) => void;
  setGateway: (s: GatewayState) => void;
  setGateways: (list: GatewayState[]) => void;
  appendLog: (l: GatewayLogLine) => void;
  setLogs: (module: string, lines: GatewayLogLine[]) => void;
  setLanguages: (l: LanguageInfo[]) => void;
  setGg: (g: GgInfo | null) => void;
  setGgInstalling: (m: string | null) => void;
  setRecent: (r: string[]) => void;
}

export const useProject = create<ProjectState>((set) => ({
  project: undefined,
  tree: [],
  gateways: {},
  logs: {},
  languages: [],
  gg: null,
  ggInstalling: null,
  recent: [],
  setProject: (project) => set({ project }),
  setTree: (tree) => set({ tree }),
  setGateway: (s) => set((st) => ({ gateways: { ...st.gateways, [s.module]: s } })),
  setGateways: (list) => set({ gateways: Object.fromEntries(list.map((g) => [g.module, g])) }),
  appendLog: (l) =>
    set((st) => {
      const prev = st.logs[l.module] ?? [];
      const next = prev.length >= LOG_LIMIT ? [...prev.slice(prev.length - LOG_LIMIT + 1), l] : [...prev, l];
      return { logs: { ...st.logs, [l.module]: next } };
    }),
  setLogs: (module, lines) => set((st) => ({ logs: { ...st.logs, [module]: lines } })),
  setLanguages: (languages) => set({ languages }),
  setGg: (gg) => set({ gg }),
  setGgInstalling: (ggInstalling) => set({ ggInstalling }),
  setRecent: (recent) => set({ recent })
}));

const NO_MODULES: ModuleManifest[] = [];
/** Stable selector: `?? []` inside a zustand selector returns a new array each call and loops React. */
export const selectModules = (s: { project: ProjectInfo | null | undefined }) => s.project?.manifest.modules ?? NO_MODULES;
