import { create } from "zustand";
import type { DeployError, DeployEvent, DeployPhase, DeploySettings, Deployment, DeployTarget, TargetCandidate } from "@polymuse/ide-protocol";
import { desktop } from "../lib/desktop";
import { useProject } from "./project";
import { useRuntime } from "./runtime";

/**
 * Deploy: settings for the self-hosted server, the project's deployable targets, and the
 * dialog that walks one deployment from packing to a live URL.
 */
interface DeployState {
  settings: DeploySettings | null;
  settingsOpen: boolean;
  deployments: Deployment[];
  targets: TargetCandidate[];
  /** The deployment being watched, if any. */
  dialog: { target: DeployTarget; name: string } | null;
  events: DeployEvent[];
  phase: DeployPhase | "idle";
  slug: string | null;
  url: string | null;
  error: DeployError | null;
  busy: boolean;
  loading: boolean;
  setSettingsOpen: (v: boolean) => void;
  load: () => Promise<void>;
  refresh: () => Promise<void>;
  open: (target?: DeployTarget) => Promise<void>;
  close: () => void;
  choose: (target: DeployTarget) => void;
  setName: (name: string) => void;
  start: () => Promise<void>;
  reset: () => void;
  /** Lifecycle actions from the deployments list. */
  act: (slug: string, action: "stop" | "restart" | "rollback") => Promise<void>;
  remove: (slug: string, data?: boolean) => Promise<void>;
}

const strip = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

let wired = false;
export function wireDeploy() {
  if (wired || !desktop) return;
  wired = true;
  desktop.deploy.onEvent((e) => {
    useDeploy.setState((s) => {
      if (!s.dialog) return {};
      // The first event can land before `start` records the slug; adopt it.
      if (s.slug && e.slug !== s.slug) return {};
      const events = [...s.events, e];
      return {
        events,
        slug: s.slug ?? e.slug,
        phase: e.phase,
        ...(e.phase === "live" || e.phase === "failed" ? { busy: false } : {}),
        ...(e.error ? { error: e.error } : {})
      };
    });
    if (e.phase === "live" || e.phase === "failed") {
      void useDeploy.getState().refresh();
      if (e.phase === "live") useRuntime.getState().notify("Deployed and live.", "success");
    }
  });
}

export const useDeploy = create<DeployState>((set, get) => ({
  settings: null,
  settingsOpen: false,
  deployments: [],
  targets: [],
  dialog: null,
  events: [],
  phase: "idle",
  slug: null,
  url: null,
  error: null,
  busy: false,
  loading: false,

  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  load: async () => {
    if (!desktop) return;
    try {
      const settings = await desktop.deploy.settings();
      set({ settings });
    } catch {
      set({ settings: { url: "", hasToken: false } });
    }
  },
  refresh: async () => {
    if (!desktop) return;
    set({ loading: true });
    try {
      const [deployments, targets] = await Promise.all([desktop.deploy.list().catch(() => [] as Deployment[]), desktop.deploy.targets().catch(() => [] as TargetCandidate[])]);
      set({ deployments, targets, loading: false });
    } catch {
      set({ loading: false });
    }
  },
  open: async (target) => {
    const project = useProject.getState().project;
    if (!project) return;
    await get().load();
    await get().refresh();
    const targets = get().targets;
    const pick = target ?? (targets.find((t) => t.kind === "app") ? { kind: "app" as const, name: targets.find((t) => t.kind === "app")!.name } : targets[0]);
    if (!pick) {
      useRuntime.getState().notify("This project has no apps or workflows to deploy yet.", "error");
      return;
    }
    const current = { kind: pick.kind, name: pick.name } as DeployTarget;
    set({ dialog: { target: current, name: pick.name }, events: [], phase: "idle", slug: null, url: null, error: null, busy: false });
  },
  close: () => set({ dialog: null }),
  choose: (target) =>
    set((s) => ({
      dialog: s.dialog ? { ...s.dialog, target, name: target.name } : null,
      events: [],
      phase: "idle",
      slug: null,
      url: null,
      error: null
    })),
  setName: (name) => set((s) => ({ dialog: s.dialog ? { ...s.dialog, name } : null })),
  reset: () => set({ events: [], phase: "idle", slug: null, url: null, error: null, busy: false }),

  start: async () => {
    const { dialog, settings } = get();
    if (!desktop || !dialog) return;
    if (!settings?.url || !settings.hasToken) {
      set({ settingsOpen: true });
      return;
    }
    set({ busy: true, events: [], phase: "idle", error: null, url: null });
    try {
      const deployment = await desktop.deploy.start({ target: dialog.target, ...(dialog.name && dialog.name !== dialog.target.name ? { name: dialog.name } : {}) }, false);
      set({ slug: deployment.slug, url: deployment.url, phase: deployment.phase });
      await get().refresh();
    } catch (e) {
      set({ busy: false, phase: "failed", error: { code: "unreachable", message: strip(e) } });
    }
  },

  act: async (slug, action) => {
    if (!desktop) return;
    try {
      const next = action === "stop" ? await desktop.deploy.stop(slug) : action === "restart" ? await desktop.deploy.restart(slug) : await desktop.deploy.rollback(slug);
      set((s) => ({ deployments: s.deployments.map((d) => (d.slug === slug ? next : d)) }));
    } catch (e) {
      useRuntime.getState().notify(strip(e), "error");
    }
  },
  remove: async (slug, data) => {
    if (!desktop) return;
    try {
      await desktop.deploy.remove(slug, data);
      set((s) => ({ deployments: s.deployments.filter((d) => d.slug !== slug) }));
      useRuntime.getState().notify(`Removed ${slug}.`, "success");
    } catch (e) {
      useRuntime.getState().notify(strip(e), "error");
    }
  }
}));
