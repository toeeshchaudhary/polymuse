import { openDB, type IDBPDatabase } from "idb";
import type { WorkflowDocument } from "@polymuse/core";

// Local-first workspace storage in IndexedDB (PRD §7.1 WS03/WS07/WS08).

const DB_NAME = "polymuse";
const DB_VERSION = 1;

export interface WorkspaceSummary {
  id: string;
  name: string;
  updatedAt: string;
  nodeCount: number;
}

let dbp: Promise<IDBPDatabase> | undefined;
function db() {
  dbp ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(d) {
      d.createObjectStore("workspaces", { keyPath: "id" });
      d.createObjectStore("meta");
    }
  });
  return dbp;
}

export async function saveWorkspace(doc: WorkflowDocument): Promise<void> {
  await (await db()).put("workspaces", doc);
  await setLastWorkspaceId(doc.id);
}

export async function loadWorkspace(id: string): Promise<WorkflowDocument | undefined> {
  return (await db()).get("workspaces", id);
}

export async function deleteWorkspace(id: string): Promise<void> {
  await (await db()).delete("workspaces", id);
}

export async function listWorkspaces(): Promise<WorkspaceSummary[]> {
  const all = (await (await db()).getAll("workspaces")) as WorkflowDocument[];
  return all
    .map((d) => ({ id: d.id, name: d.name, updatedAt: d.updatedAt, nodeCount: d.nodes.length }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getLastWorkspaceId(): Promise<string | undefined> {
  return (await db()).get("meta", "lastWorkspaceId");
}

export async function setLastWorkspaceId(id: string): Promise<void> {
  await (await db()).put("meta", id, "lastWorkspaceId");
}
