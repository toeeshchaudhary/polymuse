import { create } from "zustand";
import type { AppProcState } from "@polymuse/ide-protocol";
import { desktop } from "../lib/desktop";
import { useEditor } from "./editor";
import { pushExternalLog, useRuntime } from "./runtime";

/** Full-stack apps (apps/<name>/) and their dev servers, mirrored from the main process. */
interface AppsState {
  procs: Record<string, AppProcState>;
  logs: Record<string, string[]>;
  /** Where each app's Preview tab points. */
  urls: Record<string, string>;
}

export const useApps = create<AppsState>(() => ({ procs: {}, logs: {}, urls: {} }));

export const PREVIEW_PREFIX = "preview:";
export const isPreviewTab = (id: string) => id.startsWith(PREVIEW_PREFIX);
export const previewApp = (id: string) => id.slice(PREVIEW_PREFIX.length);

const MAX_LOG = 2000;
let wired = false;
export function wireApps() {
  if (wired || !desktop) return;
  wired = true;
  desktop.apps.onState((s) => useApps.setState((st) => ({ procs: { ...st.procs, [s.app]: s } })));
  desktop.apps.onLog(({ app, lines }) =>
    useApps.setState((st) => {
      const next = [...(st.logs[app] ?? []), ...lines];
      return { logs: { ...st.logs, [app]: next.length > MAX_LOG ? next.slice(-MAX_LOG) : next } };
    })
  );
  // Workflows an app runs through the workflow API show up in the run trace.
  desktop.apps.onWorkflowLog((e) => pushExternalLog(e));
  void desktop.apps.list().then((list) => useApps.setState({ procs: Object.fromEntries(list.map((s) => [s.app, s])) }));
}

/** Open (or focus) the Preview tab for an app. */
export function openPreview(app: string, url?: string) {
  if (url) useApps.setState((st) => ({ urls: { ...st.urls, [app]: url } }));
  useEditor.getState().open(PREVIEW_PREFIX + app);
}

/** Start an app's dev server (from the palette or the Preview tab) and show it. */
export async function runApp(app: string) {
  if (!desktop) return;
  useApps.setState((st) => ({ logs: { ...st.logs, [app]: [] } }));
  openPreview(app);
  const s = await desktop.apps.start(app);
  useApps.setState((st) => ({ procs: { ...st.procs, [app]: s }, ...(s.url ? { urls: { ...st.urls, [app]: s.url } } : {}) }));
  if (s.status !== "running") useRuntime.getState().notify(`${app} ${s.status === "starting" ? "is still starting; see its log" : s.status}. Its log is in the Preview tab.`, "error");
}
