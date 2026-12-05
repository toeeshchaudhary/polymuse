import { createEmptyWorkflow, createId, parseWorkflowDocument, type WorkflowDocument } from "@polymuse/core";
import {
  exportWorkflowJson,
  getLastWorkspaceId,
  importWorkflowJson,
  listWorkspaces,
  loadWorkspace,
  saveWorkspace,
  deleteWorkspace as dbDelete
} from "@polymuse/persistence";
import transactionTemplate from "../../../../examples/transaction-analysis.json";
import statisticsTemplate from "../../../../examples/statistics-pipeline.json";
import { useEditor } from "../stores/editor";
import { useRuntime } from "../stores/runtime";
import { useWorkspace } from "../stores/workspace";
import { desktop } from "./desktop";
import {
  connectService,
  disconnectService,
  functions,
  host,
  services,
  startHealthChecks,
  syncGrafts
} from "./runtime";

export const TEMPLATES: { id: string; name: string; description: string; doc: WorkflowDocument }[] = [
  {
    id: "transaction-analysis",
    name: "Transaction analysis",
    description: "Python stats (MCP) → TS risk scoring (Graft) → TS report (MCP)",
    doc: transactionTemplate as unknown as WorkflowDocument
  },
  {
    id: "statistics-pipeline",
    name: "Statistics pipeline",
    description: "Python statistics → TypeScript formatting",
    doc: statisticsTemplate as unknown as WorkflowDocument
  }
];

const notify = (m: string, l: "info" | "error" | "success" = "info") => useRuntime.getState().notify(m, l);

/** Load a document into the editor and (re)connect the services it references. */
export async function openDocument(doc: WorkflowDocument) {
  const keep = new Set(doc.services.map((s) => s.id));
  // Module Gateways belong to the project, not the workflow: never drop them here.
  for (const s of services.list()) {
    if (!keep.has(s.id) && s.integration === "mcp" && !s.id.startsWith("mod:")) await disconnectService(s.id, true);
  }
  useWorkspace.getState().load(doc);
  useRuntime.getState().clearResults();
  await connectWorkspaceServices();
}

export async function connectWorkspaceServices() {
  // Module services (mod:*) are connected by project-actions when their Gateway is ready.
  const docServices = useWorkspace.getState().services.filter((s) => !s.id.startsWith("mod:"));
  for (const s of docServices) services.upsert(s);
  await Promise.all([
    ...docServices.filter((s) => s.integration === "mcp" && s.enabled).map((s) => connectService(s)),
    syncGrafts()
  ]);
}

export async function saveNow() {
  const ws = useWorkspace.getState();
  const rev = ws.revision;
  try {
    const path = useEditor.getState().workflowPath;
    if (desktop && path) {
      // Project files may be committed: same sanitising as export (no credentials).
      await desktop.fs.write(path, exportWorkflowJson(ws.toDocument()));
    } else {
      await saveWorkspace(ws.toDocument());
    }
    ws.markSaved(rev);
  } catch (e) {
    notify(`Save failed: ${e instanceof Error ? e.message : e}`, "error");
  }
}

export async function newWorkspace() {
  await saveNow();
  const doc = createEmptyWorkflow("untitled");
  // keep currently connected services available in the new workspace
  doc.services = useWorkspace.getState().services;
  await openDocument(doc);
  await saveNow();
}

export async function openTemplate(id: string) {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return;
  await saveNow();
  const now = new Date().toISOString();
  await openDocument({ ...structuredClone(t.doc), id: createId("wf"), createdAt: now, updatedAt: now });
  await saveNow();
  notify(`Loaded template: ${t.name}`, "success");
}

export async function openSaved(id: string) {
  await saveNow();
  const doc = await loadWorkspace(id);
  if (!doc) return notify("Workspace not found", "error");
  const r = parseWorkflowDocument(doc);
  if (!r.ok) return notify(`Stored workspace is invalid: ${r.issues[0]}`, "error");
  await openDocument(r.document);
}

export async function duplicateWorkspace() {
  const doc = useWorkspace.getState().toDocument();
  const now = new Date().toISOString();
  await saveNow();
  await openDocument({ ...doc, id: createId("wf"), name: `${doc.name}-copy`, createdAt: now, updatedAt: now });
  await saveNow();
}

export async function deleteWorkspace(id: string) {
  await dbDelete(id);
  if (useWorkspace.getState().id === id) await newWorkspace();
}

export { listWorkspaces };

export function exportCurrent() {
  const doc = useWorkspace.getState().toDocument();
  const blob = new Blob([exportWorkflowJson(doc)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${doc.name.replace(/[^\w.-]+/g, "-")}.polymuse.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  notify("Exported (credentials excluded)", "success");
}

export async function importFromFile(file: File) {
  const r = importWorkflowJson(await file.text());
  if (!r.ok) return notify(`Import rejected: ${r.issues.slice(0, 3).join("; ")}`, "error");
  await saveNow();
  const now = new Date().toISOString();
  // New id so an import never silently overwrites a stored workspace.
  await openDocument({ ...r.document, id: createId("wf"), updatedAt: now });
  await saveNow();
  notify(`Imported "${r.document.name}"`, "success");
}

/** Point nodes at the live function id when tool naming differs (e.g. Class.method). */
function rebindNodes() {
  const ws = useWorkspace.getState();
  let changed = false;
  const nodes = ws.nodes.map((n) => {
    if (functions.has(n.data.functionId)) return n;
    const def = functions.resolve(n.data.functionId);
    if (!def) return n;
    changed = true;
    return { ...n, data: { ...n.data, functionId: def.id } };
  });
  if (changed) useWorkspace.setState({ nodes, revision: ws.revision + 1 });
}

let booted = false;
export async function bootstrap() {
  if (booted) return;
  booted = true;
  const { bootstrapDesktop } = await import("./project-actions");

  let rebindTimer: ReturnType<typeof setTimeout> | undefined;
  functions.subscribe(() => {
    clearTimeout(rebindTimer);
    rebindTimer = setTimeout(rebindNodes, 50);
  });

  // Autosave (WS08)
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  useWorkspace.subscribe((s, prev) => {
    if (s.revision !== prev.revision && s.revision !== s.savedRevision) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void saveNow(), 700);
    }
  });

  // Reconnect host-mode services whenever the host (re)appears.
  let wasOpen = false;
  host.onState((st) => {
    if (st === "open" && wasOpen === false) {
      wasOpen = true;
      void connectWorkspaceServices();
    }
    if (st === "closed") wasOpen = false;
  });

  if (desktop) {
    host.setUrl(await desktop.hostUrl());
    try {
      await host.connect();
    } catch {
      /* the embedded host retries on its own */
    }
    await bootstrapDesktop();
    startHealthChecks();
    return;
  }

  let doc: WorkflowDocument | undefined;
  try {
    const last = await getLastWorkspaceId();
    if (last) doc = await loadWorkspace(last);
    if (!doc && (await listWorkspaces()).length === 0) doc = undefined;
  } catch {
    /* IndexedDB unavailable: run in-memory */
  }
  if (!doc) {
    const now = new Date().toISOString();
    doc = { ...structuredClone(TEMPLATES[0].doc), id: createId("wf"), createdAt: now, updatedAt: now };
  }
  useWorkspace.getState().load(doc);
  for (const s of doc.services) services.upsert(s);

  try {
    await host.connect(); // triggers connectWorkspaceServices via onState
  } catch {
    // Host not running: direct-mode services can still connect.
    await connectWorkspaceServices();
  }
  startHealthChecks();
}
