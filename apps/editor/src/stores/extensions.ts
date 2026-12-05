/**
 * Open VSX catalog + installed package state. Contributions (themes, snippets) are
 * mirrored into the Monaco/CSS layer whenever packages or activation change.
 */
import { create } from "zustand";
import type {
  ExtensionInstallRequest,
  ExtensionProgress,
  ExtensionSearchResult,
  ExtensionSnippetSet,
  ExtensionTheme,
  InstalledExtension
} from "@polymuse/ide-protocol";
import { desktop, isDesktop } from "../lib/desktop";
import { setSnippetSets, setThemeSpec } from "../lib/contributions";
import { useRuntime } from "./runtime";

export type ExtensionsTab = "browse" | "installed";

const THEME_VARS = [
  "--color-obsidian",
  "--color-panel",
  "--color-slate",
  "--color-input",
  "--color-elevated",
  "--color-toolbar",
  "--color-hover",
  "--color-selected",
  "--color-border",
  "--color-border-strong",
  "--color-text",
  "--color-bright",
  "--color-muted",
  "--color-faint",
  "--color-accent",
  "--color-accent-hover",
  "--color-accent-text",
  "--color-success",
  "--color-warn",
  "--color-error"
] as const;

let defaults: Map<string, string> | null = null;

function captureDefaults() {
  if (defaults) return defaults;
  const style = getComputedStyle(document.documentElement);
  defaults = new Map(THEME_VARS.map((k) => [k, style.getPropertyValue(k).trim()]));
  return defaults;
}

/** Apply a theme's workbench colors to the Polymuse design tokens. */
export function applyThemeCss(theme: ExtensionTheme | null) {
  const root = document.documentElement;
  const base = captureDefaults();
  for (const key of THEME_VARS) {
    const value = theme?.cssVars[key];
    if (value) root.style.setProperty(key, value);
    else if (base.get(key)) root.style.setProperty(key, base.get(key)!);
    else root.style.removeProperty(key);
  }
  root.style.colorScheme = theme ? (theme.uiTheme === "vs" || theme.uiTheme === "hc-light" ? "light" : "dark") : "dark";
  if (theme) root.dataset.extensionTheme = theme.id;
  else delete root.dataset.extensionTheme;
}

interface ExtensionsState {
  ready: boolean;
  error: string | null;
  installed: InstalledExtension[];
  themes: ExtensionTheme[];
  snippets: ExtensionSnippetSet[];
  activeTheme: string | null;
  /** Theme under temporary preview; null when the applied theme is showing. */
  previewTheme: string | null;
  progress: Record<string, ExtensionProgress>;
  tab: ExtensionsTab;

  query: string;
  sortBy: string;
  results: ExtensionSearchResult["extensions"];
  total: number;
  offset: number;
  searching: boolean;
  searchError: string | null;
  rateLimited: boolean;

  init: () => Promise<void>;
  setTab: (tab: ExtensionsTab) => void;
  search: (query?: string, sortBy?: string, append?: boolean) => Promise<void>;
  loadMore: () => Promise<void>;
  install: (req: ExtensionInstallRequest) => Promise<InstalledExtension>;
  installVsix: () => Promise<InstalledExtension | null>;
  update: (id: string) => Promise<InstalledExtension>;
  rollback: (id: string) => Promise<InstalledExtension>;
  setEnabled: (id: string, enabled: boolean) => Promise<InstalledExtension>;
  uninstall: (id: string) => Promise<void>;
  applyTheme: (id: string | null) => Promise<void>;
  preview: (id: string | null) => void;
  cancelPreview: () => void;
  applyInstalledVersion: (namespace: string, name: string) => string | undefined;
  reloadContributions: () => Promise<void>;
}

const report = (e: unknown) => (e instanceof Error ? e.message : String(e));

let searchSeq = 0;
let wired = false;

export const useExtensions = create<ExtensionsState>((set, get) => ({
  ready: false,
  error: null,
  installed: [],
  themes: [],
  snippets: [],
  activeTheme: null,
  previewTheme: null,
  progress: {},
  tab: "browse",

  query: "",
  sortBy: "relevance",
  results: [],
  total: 0,
  offset: 0,
  searching: false,
  searchError: null,
  rateLimited: false,

  init: async () => {
    if (!desktop || get().ready) return;
    try {
      const [installed, themes, snippets, activeTheme] = await Promise.all([
        desktop.extensions.list(),
        desktop.extensions.themes(),
        desktop.extensions.snippets(),
        desktop.extensions.activeTheme()
      ]);
      const active = themes.find((t) => t.id === activeTheme) ?? null;
      set({ ready: true, installed, themes, snippets, activeTheme: active?.id ?? null, error: null });
      setSnippetSets(snippets);
      setThemeSpec(active);
      applyThemeCss(active);
    } catch (e) {
      set({ error: report(e), ready: false });
      return;
    }
    if (wired) return;
    wired = true;
    desktop.extensions.onProgress((e) => set((s) => ({ progress: { ...s.progress, [e.id]: e } })));
    desktop.extensions.onChanged((list) => {
      set({ installed: list });
      void get()
        .reloadContributions()
        .catch((e) => useRuntime.getState().notify(`Extensions: ${report(e)}`, "error"));
    });
  },

  setTab: (tab) => set({ tab }),

  search: async (query, sortBy, append = false) => {
    if (!desktop) return;
    const q = query ?? get().query;
    const sort = sortBy ?? get().sortBy;
    const seq = ++searchSeq;
    const offset = append ? get().results.length : 0;
    set({ query: q, sortBy: sort, searching: true, searchError: null, rateLimited: false });
    try {
      const r = await desktop.extensions.search(q, { size: 24, offset, sortBy: sort });
      if (seq !== searchSeq) return; // a stale response must not replace newer results
      set((s) => ({
        results: append ? [...s.results, ...r.extensions] : r.extensions,
        total: r.total,
        offset: offset + r.extensions.length,
        searching: false,
        rateLimited: !!r.rateLimited,
        searchError: r.rateLimited ? "The registry is rate-limiting requests. Try again in a moment." : null
      }));
    } catch (e) {
      if (seq !== searchSeq) return;
      set({ searching: false, searchError: report(e) });
    }
  },

  loadMore: async () => {
    const s = get();
    if (s.searching || s.results.length >= s.total) return;
    await s.search(s.query, s.sortBy, true);
  },

  install: async (req) => {
    if (!desktop) throw new Error("Extensions are only available in the desktop app.");
    try {
      const ext = await desktop.extensions.install(req);
      useRuntime.getState().notify(`Installed ${ext.displayName} ${ext.version}.`, "success");
      return ext;
    } catch (e) {
      useRuntime.getState().notify(`Install failed: ${report(e)}`, "error");
      throw e;
    } finally {
      void get().reloadContributions();
    }
  },

  installVsix: async () => {
    if (!desktop) return null;
    try {
      const ext = await desktop.extensions.installVsix();
      if (ext) useRuntime.getState().notify(`Installed ${ext.displayName} ${ext.version} from a local package.`, "success");
      return ext;
    } catch (e) {
      useRuntime.getState().notify(`Install failed: ${report(e)}`, "error");
      throw e;
    } finally {
      void get().reloadContributions();
    }
  },

  update: async (id) => {
    if (!desktop) throw new Error("Extensions are only available in the desktop app.");
    try {
      const ext = await desktop.extensions.update(id);
      useRuntime.getState().notify(`Updated ${ext.displayName} to ${ext.version}.`, "success");
      return ext;
    } catch (e) {
      useRuntime.getState().notify(`Update failed: ${report(e)}`, "error");
      throw e;
    } finally {
      void get().reloadContributions();
    }
  },

  rollback: async (id) => {
    if (!desktop) throw new Error("Extensions are only available in the desktop app.");
    try {
      const ext = await desktop.extensions.rollback(id);
      useRuntime.getState().notify(`Rolled ${ext.displayName} back to ${ext.version}.`, "success");
      return ext;
    } catch (e) {
      useRuntime.getState().notify(`Rollback failed: ${report(e)}`, "error");
      throw e;
    } finally {
      void get().reloadContributions();
    }
  },

  setEnabled: async (id, enabled) => {
    if (!desktop) throw new Error("Extensions are only available in the desktop app.");
    try {
      const ext = await desktop.extensions.setEnabled(id, enabled);
      void get().reloadContributions();
      return ext;
    } catch (e) {
      useRuntime.getState().notify(report(e), "error");
      throw e;
    }
  },

  uninstall: async (id) => {
    if (!desktop) throw new Error("Extensions are only available in the desktop app.");
    const ext = get().installed.find((x) => x.id === id);
    try {
      await desktop.extensions.uninstall(id);
      useRuntime.getState().notify(`Removed ${ext?.displayName ?? id}.`, "info");
    } catch (e) {
      useRuntime.getState().notify(`Remove failed: ${report(e)}`, "error");
      throw e;
    } finally {
      await get().reloadContributions();
    }
  },

  applyTheme: async (id) => {
    if (!desktop) return;
    const theme = id ? get().themes.find((t) => t.id === id) ?? null : null;
    await desktop.extensions.setActiveTheme(theme?.id ?? null);
    set({ activeTheme: theme?.id ?? null, previewTheme: null });
    setThemeSpec(theme);
    applyThemeCss(theme);
  },

  preview: (id) => {
    const theme = id ? get().themes.find((t) => t.id === id) ?? null : null;
    set({ previewTheme: theme?.id ?? null });
    setThemeSpec(theme);
    applyThemeCss(theme);
  },

  cancelPreview: () => {
    const activeId = get().activeTheme;
    const theme = activeId ? get().themes.find((t) => t.id === activeId) ?? null : null;
    set({ previewTheme: null });
    setThemeSpec(theme);
    applyThemeCss(theme);
  },

  applyInstalledVersion: (namespace, name) => get().installed.find((e) => e.namespace.toLowerCase() === namespace.toLowerCase() && e.name.toLowerCase() === name.toLowerCase())?.version,

  reloadContributions: async () => {
    if (!desktop) return;
    const [installed, themes, snippets, activeTheme] = await Promise.all([
      desktop.extensions.list(),
      desktop.extensions.themes(),
      desktop.extensions.snippets(),
      desktop.extensions.activeTheme()
    ]);
    const active = themes.find((t) => t.id === activeTheme) ?? null;
    const previewId = get().previewTheme;
    const preview = previewId ? themes.find((t) => t.id === previewId) ?? null : null;
    set({ installed, themes, snippets, activeTheme: active?.id ?? null, previewTheme: preview?.id ?? null });
    setSnippetSets(snippets);
    if (preview) {
      setThemeSpec(preview);
      applyThemeCss(preview);
    } else {
      setThemeSpec(active);
      applyThemeCss(active);
    }
  }
}));

if (isDesktop) {
  void useExtensions.getState().init().catch(() => undefined);
}
