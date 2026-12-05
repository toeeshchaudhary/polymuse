/**
 * A `ProjectLike` for a plain folder: an extracted deploy release, or a project opened by
 * `polymuse serve`. It reads polymuse.json once and doesn't watch files itself (callers that
 * care, like the CLI, watch and tell the runtime what changed).
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ModuleManifest, ProjectManifest } from "@polymuse/ide-protocol";
import type { ProjectLike } from "./project-like";

export class FolderProject implements ProjectLike {
  constructor(
    readonly root: string,
    readonly manifest: ProjectManifest
  ) {}

  /** Open a folder; a missing polymuse.json means a project with no modules. */
  static open(root: string): FolderProject {
    const abs = path.resolve(root);
    if (!existsSync(abs)) throw new Error(`${abs} doesn't exist.`);
    const file = path.join(abs, "polymuse.json");
    const manifest: ProjectManifest = existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as ProjectManifest)
      : { name: path.basename(abs), version: 1, modules: [] };
    manifest.modules ??= [];
    return new FolderProject(abs, manifest);
  }

  module(name: string) {
    return this.manifest.modules.find((m) => m.name === name);
  }
  moduleDir(m: ModuleManifest) {
    return this.resolve(m.dir);
  }
  moduleFor(rel: string) {
    return this.manifest.modules.find((m) => rel === m.dir || rel.startsWith(m.dir + "/"));
  }
  runDir(name: string) {
    const d = path.join(this.root, ".polymuse", "run", name);
    mkdirSync(d, { recursive: true });
    return d;
  }
  resolve(rel: string) {
    return path.join(this.root, rel);
  }
  on() {
    return this;
  }
}
