/**
 * Open code files: one Monaco model per project path. Monaco itself loads lazily, so
 * this module only touches it after the first file opens.
 */
import type * as Monaco from "monaco-editor";
import { useEditor } from "../stores/editor";
import { useRuntime } from "../stores/runtime";
import { desktop } from "./desktop";

type MonacoNs = typeof Monaco;
let monacoNs: MonacoNs | undefined;

export async function loadMonaco(): Promise<MonacoNs> {
  if (!monacoNs) monacoNs = (await import("./monaco-setup")).monaco;
  return monacoNs;
}

interface Entry {
  model: Monaco.editor.ITextModel;
  saved: number;
}
const entries = new Map<string, Entry>();

const LANG_BY_EXT: Record<string, string> = {
  py: "python",
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  cjs: "javascript",
  mjs: "javascript",
  json: "json",
  java: "java",
  cs: "csharp",
  csproj: "xml",
  php: "php",
  rb: "ruby",
  md: "markdown",
  toml: "ini",
  yml: "yaml",
  yaml: "yaml",
  html: "html",
  css: "css",
  xml: "xml",
  sh: "shell",
  ps1: "powershell",
  txt: "plaintext"
};

export function languageFor(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return LANG_BY_EXT[ext] ?? "plaintext";
}

export function getModel(path: string): Monaco.editor.ITextModel | undefined {
  return entries.get(path)?.model;
}

function trackDirty(path: string, e: Entry) {
  e.model.onDidChangeContent(() => {
    const dirty = e.model.getAlternativeVersionId() !== e.saved;
    const tab = useEditor.getState().tabs.find((t) => t.path === path);
    if (tab && tab.dirty !== dirty) useEditor.getState().setDirty(path, dirty);
  });
}

/** Ensure a model exists for `path` (reads the file on first open). */
export async function ensureModel(path: string): Promise<Monaco.editor.ITextModel> {
  const existing = entries.get(path);
  if (existing && !existing.model.isDisposed()) return existing.model;
  if (!desktop) throw new Error("Files are only available in the desktop app");
  const [monaco, text] = await Promise.all([loadMonaco(), desktop.fs.read(path)]);
  const uri = monaco.Uri.parse(`file:///${path}`);
  const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(text, languageFor(path), uri);
  const e: Entry = { model, saved: model.getAlternativeVersionId() };
  entries.set(path, e);
  trackDirty(path, e);
  return model;
}

export async function openFileTab(path: string, opts?: { preview?: boolean }) {
  useEditor.getState().open(path, opts);
  try {
    await ensureModel(path);
  } catch (e) {
    useEditor.getState().close(path);
    useRuntime.getState().notify(`Could not open ${path}: ${e instanceof Error ? e.message : e}`, "error");
  }
}

export async function saveFile(path: string) {
  const e = entries.get(path);
  if (!e || !desktop) return;
  try {
    await desktop.fs.write(path, e.model.getValue());
    e.saved = e.model.getAlternativeVersionId();
    useEditor.getState().setDirty(path, false);
  } catch (err) {
    useRuntime.getState().notify(`Save failed: ${err instanceof Error ? err.message : err}`, "error");
  }
}

export async function saveAll() {
  for (const t of useEditor.getState().tabs) if (t.dirty) await saveFile(t.path);
}

/** Pick up changes made outside the editor for files with no unsaved edits. */
export async function reloadOpenFiles(paths: string[]) {
  if (!desktop) return;
  for (const p of paths) {
    const e = entries.get(p);
    if (!e || e.model.isDisposed()) continue;
    if (e.model.getAlternativeVersionId() !== e.saved) continue; // user has unsaved edits: keep them
    try {
      const text = await desktop.fs.read(p);
      if (text !== e.model.getValue()) {
        e.model.setValue(text);
        e.saved = e.model.getAlternativeVersionId();
      }
    } catch {
      /* deleted: leave the tab; saving recreates it */
    }
  }
}

export function disposeModel(path: string) {
  const e = entries.get(path);
  e?.model.dispose();
  entries.delete(path);
}

export function renameModel(from: string, to: string) {
  for (const [p, e] of [...entries]) {
    if (p === from || p.startsWith(from + "/")) {
      e.model.dispose();
      entries.delete(p);
      void to;
    }
  }
}
