import { wirePresence } from "./presence";
import { wireApps } from "../stores/apps";
import { loadRuns, wireRuns } from "../stores/runs";
import { wireMuse } from "../stores/muse";
/**
 * Desktop mode: the open project, its modules' Gateways, and workflow files.
 *
 * Each module's Gateway becomes a service `mod:<module>` (via the embedded host). When a
 * Gateway becomes ready (its `generation` bumps) the service is (re)connected and
 * re-discovered, so saving code turns into fresh nodes with no user action.
 */
import { createEmptyWorkflow, parseWorkflowDocument, type ServiceDefinition, type SupportedLanguage, type WorkflowDocument } from "@polymuse/core";
import { exportWorkflowJson } from "@polymuse/persistence";
import type { GatewayState, ModuleLanguage, ProjectInfo } from "@polymuse/ide-protocol";
import { useEditor } from "../stores/editor";
import { useProject } from "../stores/project";
import { useRuntime } from "../stores/runtime";
import { useWorkspace } from "../stores/workspace";
import { desktop, moduleServiceId } from "./desktop";
import { reloadOpenFiles } from "./monaco-models";
import { connectService, host, services } from "./runtime";
import { openDocument } from "./workspace-actions";

const notify = (m: string, l: "info" | "error" | "success" = "info") => useRuntime.getState().notify(m, l);
const LAST_WORKFLOW = (root: string) => `polymuse.lastWorkflow:${root}`;

const LANGUAGE: Record<ModuleLanguage, SupportedLanguage> = {
  python: "python",
  typescript: "typescript",
  javascript: "javascript",
  java: "java",
  csharp: "csharp",
  php: "php",
  ruby: "ruby"
};

const connectedGeneration = new Map<string, number>();

function moduleService(st: GatewayState): ServiceDefinition {
  const id = moduleServiceId(st.module);
  const existing = services.get(id);
  const now = new Date().toISOString();
  return {
    id,
    name: st.module,
    language: LANGUAGE[st.language],
    integration: "mcp",
    endpoint: st.mcpUrl || "http://127.0.0.1:0/mcp",
    adapterId: "via:host",
    enabled: true,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
}

const STATUS_TEXT: Partial<Record<GatewayState["status"], string>> = {
  stopped: "Gateway stopped",
  building: "Building…",
  starting: "Starting Gateway…",
  restarting: "Restarting Gateway…"
};

/** Mirror one Gateway into the service registry and the open workflow. */
export function syncModuleService(st: GatewayState) {
  const def = moduleService(st);
  services.upsert(def);
  const ws = useWorkspace.getState();
  const inDoc = ws.services.find((s) => s.id === def.id);
  if (!inDoc || inDoc.endpoint !== def.endpoint) ws.upsertService(def);

  if (st.status === "running") {
    if (connectedGeneration.get(def.id) !== st.generation || services.getStatus(def.id).state === "failed") {
      connectedGeneration.set(def.id, st.generation);
      void connectService(def);
    }
    return;
  }
  connectedGeneration.delete(def.id);
  if (st.status === "failed") services.setStatus(def.id, { state: "failed", message: st.error ?? "Gateway failed" });
  else services.setStatus(def.id, { state: st.status === "stopped" ? "disconnected" : "connecting", message: STATUS_TEXT[st.status] });
}

export function syncAllModuleServices() {
  for (const st of Object.values(useProject.getState().gateways)) syncModuleService(st);
}

let treeTimer: ReturnType<typeof setTimeout> | undefined;
export function refreshTree() {
  clearTimeout(treeTimer);
  treeTimer = setTimeout(async () => {
    if (!desktop || !useProject.getState().project) return;
    try {
      useProject.getState().setTree(await desktop.fs.tree());
    } catch {
      /* project closed meanwhile */
    }
  }, 60);
}

async function refreshGateways() {
  if (!desktop) return;
  const list = await desktop.gateways.list();
  useProject.getState().setGateways(list);
  await Promise.all(list.map(async (g) => useProject.getState().setLogs(g.module, await desktop!.gateways.logs(g.module))));
  syncAllModuleServices();
}

async function listWorkflowFiles(): Promise<string[]> {
  const tree = useProject.getState().tree;
  const wf = tree.find((n) => n.type === "dir" && n.name === "workflows");
  return (wf?.children ?? []).filter((n) => n.type === "file" && n.name.endsWith(".json")).map((n) => n.path);
}

/** Open a workflow file on the canvas (saving the current one first). */
export async function openWorkflowFile(path: string) {
  if (!desktop) return;
  // Reopening the workflow that is already open means its file changed on disk (Muse rewrote it);
  // saving first would write the stale canvas over the new file.
  if (useEditor.getState().workflowPath !== path) {
    const { saveNow } = await import("./workspace-actions");
    await saveNow();
  }
  let doc: WorkflowDocument;
  try {
    const raw = JSON.parse(await desktop.fs.read(path));
    const r = parseWorkflowDocument(raw);
    if (!r.ok) {
      notify(`${path} is not a valid workflow: ${r.issues[0]}`, "error");
      return;
    }
    doc = r.document;
  } catch (e) {
    notify(`Could not open ${path}: ${e instanceof Error ? e.message : e}`, "error");
    return;
  }
  useEditor.getState().setWorkflowPath(path);
  await openDocument(doc);
  syncAllModuleServices();
  const root = useProject.getState().project?.root;
  if (root) localStorage.setItem(LAST_WORKFLOW(root), path);
  useEditor.getState().activate("canvas");
}

function slug(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "workflow";
}

export async function newWorkflowFile(name = "untitled") {
  if (!desktop) return;
  const existing = new Set(await listWorkflowFiles());
  let path = `workflows/${slug(name)}.polymuse.json`;
  for (let i = 2; existing.has(path); i++) path = `workflows/${slug(name)}-${i}.polymuse.json`;
  const doc = createEmptyWorkflow(name);
  doc.services = Object.values(useProject.getState().gateways).map(moduleService);
  await desktop.fs.createFile(path, exportWorkflowJson(doc));
  refreshTree();
  await openWorkflowFile(path);
  notify(`Created ${path}`, "success");
}

async function openInitialWorkflow(p: ProjectInfo) {
  const files = await listWorkflowFiles();
  const last = localStorage.getItem(LAST_WORKFLOW(p.root));
  const pick = last && files.includes(last) ? last : files[0];
  if (pick) return openWorkflowFile(pick);
  return newWorkflowFile("main");
}

async function onProjectOpened(p: ProjectInfo) {
  useProject.getState().setProject(p);
  useEditor.getState().reset();
  if (!desktop) return;
  useProject.getState().setTree(await desktop.fs.tree());
  await refreshGateways();
  void loadRuns();
  await openInitialWorkflow(p);
}

export async function openProjectDialog() {
  try {
    await desktop?.project.openDialog();
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e), "error");
  }
}

export async function openProjectPath(root: string) {
  try {
    await desktop?.project.open(root);
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e), "error");
  }
}

/** Back to the Welcome screen: save the open workflow, stop the project's Gateways. */
export async function closeProject() {
  if (!desktop || !useProject.getState().project) return;
  try {
    const { saveNow } = await import("./workspace-actions");
    await saveNow();
    await desktop.project.close();
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e), "error");
  }
}

export async function createSampleProject() {
  try {
    await desktop?.project.createSample();
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e), "error");
  }
}

export async function createModule(name: string, language: ModuleLanguage) {
  if (!desktop) return;
  const m = await desktop.modules.create({ name, language });
  refreshTree();
  notify(`Created module ${m.name}. Starting its Gateway…`, "success");
  const { openFileTab } = await import("./monaco-models");
  await openFileTab(`${m.dir}/${m.entry}`);
}

export async function installGg() {
  if (!desktop) return;
  const st = useProject.getState();
  st.setGgInstalling("Starting download…");
  try {
    const info = await desktop.gateways.installGg((msg) => useProject.getState().setGgInstalling(msg));
    st.setGg(info);
    notify(`Graftcode Gateway installed: ${info.path}`, "success");
  } catch (e) {
    notify(`Install failed: ${e instanceof Error ? e.message : e}`, "error");
  } finally {
    useProject.getState().setGgInstalling(null);
  }
}

let desktopBooted = false;
/** Wire the bridge. Returns once the project (if any) is loaded. */
export async function bootstrapDesktop() {
  if (!desktop || desktopBooted) return;
  desktopBooted = true;
  host.setUrl(await desktop.hostUrl());
  wirePresence();
  wireApps();
  wireRuns();
  // Muse can open workflows, files and previews while its panel is closed.
  wireMuse();

  desktop.gateways.onState((s) => {
    useProject.getState().setGateway(s);
    syncModuleService(s);
  });
  desktop.gateways.onLog((l) => useProject.getState().appendLog(l));
  desktop.fs.onChange((e) => {
    refreshTree();
    void reloadOpenFiles(e.paths);
  });
  desktop.project.onChanged((p) => {
    const prev = useProject.getState().project;
    if (p && prev && p.root === prev.root) {
      useProject.getState().setProject(p);
      refreshTree();
      void refreshGateways();
      return;
    }
    if (p) void onProjectOpened(p);
    else {
      useProject.getState().setProject(null);
      useEditor.getState().reset();
      useRuntime.getState().clearResults();
      void desktop!.project.recent().then((r) => useProject.getState().setRecent(r));
    }
  });

  const [languages, gg, recent] = await Promise.all([desktop.modules.languages(), desktop.gateways.gg(), desktop.project.recent()]);
  useProject.getState().setLanguages(languages);
  useProject.getState().setGg(gg);
  useProject.getState().setRecent(recent);

  const p = await desktop.project.current();
  if (p) await onProjectOpened(p);
  else useProject.getState().setProject(null);
}

