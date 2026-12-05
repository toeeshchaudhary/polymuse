/**
 * The open project: a folder with a `polymuse.json` manifest, one sub-folder per module
 * under `modules/`, and workflows under `workflows/`. Every file operation is confined to
 * the project root.
 */
import { shell } from "electron";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { EventEmitter } from "node:events";
import type { FileNode, ModuleManifest, NewModuleRequest, ProjectInfo, ProjectManifest } from "@polymuse/ide-protocol";
import { LANGUAGES } from "@polymuse/runtime";

export const MANIFEST = "polymuse.json";
/** Folders the explorer and watcher skip. */
const HIDDEN = new Set([".polymuse", ".git", "node_modules", "__pycache__", ".graftcode", ".venv", "venv", "dist", "build", "bin", "obj"]);
const MAX_READ = 5 * 1024 * 1024;

export class Project extends EventEmitter {
  private watcher?: FSWatcher;
  private pending = new Set<string>();
  private flushTimer?: NodeJS.Timeout;

  private constructor(readonly root: string, public manifest: ProjectManifest) {
    super();
  }

  static open(root: string): Project {
    const abs = path.resolve(root);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`${abs} is not a folder`);
    const file = path.join(abs, MANIFEST);
    let manifest: ProjectManifest;
    if (existsSync(file)) {
      manifest = JSON.parse(readFileSync(file, "utf8")) as ProjectManifest;
      if (!Array.isArray(manifest.modules)) manifest.modules = [];
    } else {
      manifest = { name: path.basename(abs), version: 1, modules: [] };
      writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
    }
    for (const d of ["modules", "workflows"]) mkdirSync(path.join(abs, d), { recursive: true });
    const p = new Project(abs, manifest);
    p.startWatching();
    return p;
  }

  info(): ProjectInfo {
    return { root: this.root, manifest: this.manifest };
  }

  close() {
    this.watcher?.close();
    clearTimeout(this.flushTimer);
  }

  /** Resolve a project-relative path, refusing anything that escapes the root. */
  resolve(rel: string): string {
    const abs = path.resolve(this.root, rel.replace(/^[/\\]+/, ""));
    const r = path.relative(this.root, abs);
    if (r.startsWith("..") || path.isAbsolute(r)) throw new Error(`Path is outside the project: ${rel}`);
    return abs;
  }

  rel(abs: string): string {
    return path.relative(this.root, abs).split(path.sep).join("/");
  }

  saveManifest() {
    writeFileSync(path.join(this.root, MANIFEST), JSON.stringify(this.manifest, null, 2) + "\n");
    this.emit("manifest", this.manifest);
  }

  tree(): FileNode[] {
    const walk = (abs: string, depth: number): FileNode[] => {
      if (depth > 12) return [];
      const entries = readdirSync(abs, { withFileTypes: true })
        .filter((e) => !HIDDEN.has(e.name) && !(e.name.startsWith(".") && e.name !== ".env.example"))
        .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
      return entries.map((e) => {
        const p = path.join(abs, e.name);
        return e.isDirectory()
          ? { name: e.name, path: this.rel(p), type: "dir" as const, children: walk(p, depth + 1) }
          : { name: e.name, path: this.rel(p), type: "file" as const };
      });
    };
    return walk(this.root, 0);
  }

  async read(rel: string): Promise<string> {
    const abs = this.resolve(rel);
    if (statSync(abs).size > MAX_READ) throw new Error("File is larger than 5 MB; open it in another editor.");
    return readFile(abs, "utf8");
  }

  async write(rel: string, content: string) {
    const abs = this.resolve(rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    await writeFile(abs, content, "utf8");
  }

  createFile(rel: string, content = "") {
    const abs = this.resolve(rel);
    if (existsSync(abs)) throw new Error(`${rel} already exists`);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }

  createDir(rel: string) {
    mkdirSync(this.resolve(rel), { recursive: true });
  }

  rename(from: string, to: string) {
    const a = this.resolve(from);
    const b = this.resolve(to);
    if (existsSync(b)) throw new Error(`${to} already exists`);
    renameSync(a, b);
  }

  async remove(rel: string) {
    const abs = this.resolve(rel);
    if (abs === this.root) throw new Error("Refusing to delete the project root");
    await shell.trashItem(abs);
  }

  reveal(rel: string) {
    shell.showItemInFolder(this.resolve(rel));
  }

  module(name: string): ModuleManifest | undefined {
    return this.manifest.modules.find((m) => m.name === name);
  }

  moduleDir(m: ModuleManifest): string {
    return this.resolve(m.dir);
  }

  /** Which module (if any) a project-relative path belongs to. */
  moduleFor(rel: string): ModuleManifest | undefined {
    return this.manifest.modules.find((m) => rel === m.dir || rel.startsWith(m.dir + "/"));
  }

  createModule(req: NewModuleRequest): ModuleManifest {
    const name = req.name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!name) throw new Error("Give the module a name (letters, digits and dashes)");
    if (this.module(name)) throw new Error(`A module called ${name} already exists`);
    const lang = LANGUAGES[req.language];
    if (!lang) throw new Error(`Unknown language ${req.language}`);
    const dir = `modules/${name}`;
    const abs = this.resolve(dir);
    if (existsSync(abs) && readdirSync(abs).length) throw new Error(`${dir} already exists and is not empty`);
    const s = lang.scaffold(name);
    for (const [rel, content] of Object.entries(s.files)) {
      const f = path.join(abs, rel);
      mkdirSync(path.dirname(f), { recursive: true });
      writeFileSync(f, content);
    }
    const m: ModuleManifest = { name, dir, language: req.language, entry: s.entry, className: s.className };
    this.manifest.modules.push(m);
    this.saveManifest();
    return m;
  }

  async removeModule(name: string) {
    const m = this.module(name);
    if (!m) return;
    this.manifest.modules = this.manifest.modules.filter((x) => x.name !== name);
    this.saveManifest();
    await shell.trashItem(this.resolve(m.dir)).catch(() => {});
  }

  /** Per-module scratch folder for gg's cwd (its .graftcode cache must not sit inside the module). */
  runDir(name: string): string {
    const d = path.join(this.root, ".polymuse", "run", name);
    mkdirSync(d, { recursive: true });
    return d;
  }

  private startWatching() {
    try {
      this.watcher = watch(this.root, { recursive: true }, (_event, filename) => {
        if (!filename) return;
        const rel = String(filename).split(path.sep).join("/");
        if (rel.split("/").some((seg) => HIDDEN.has(seg))) return;
        this.pending.add(rel);
        clearTimeout(this.flushTimer);
        this.flushTimer = setTimeout(() => {
          const paths = [...this.pending];
          this.pending.clear();
          if (paths.includes(MANIFEST)) this.reloadManifest();
          this.emit("change", paths);
        }, 250);
      });
    } catch (e) {
      console.warn("file watching unavailable:", e);
    }
  }

  private reloadManifest() {
    try {
      const next = JSON.parse(readFileSync(path.join(this.root, MANIFEST), "utf8")) as ProjectManifest;
      if (JSON.stringify(next) !== JSON.stringify(this.manifest)) {
        this.manifest = next;
        this.emit("manifest", next);
      }
    } catch {
      /* half-written file; the next change event retries */
    }
  }
}

/** Copy the bundled sample project into `dest` (must not exist or be empty). */
export function copySample(sampleDir: string, dest: string) {
  if (existsSync(dest) && readdirSync(dest).length) throw new Error(`${dest} is not empty`);
  cpSync(sampleDir, dest, { recursive: true });
}
