import type { ModuleManifest, ProjectManifest } from "@polymuse/ide-protocol";

/**
 * What the runtime needs from an open project. The desktop's `Project` class satisfies this
 * structurally; the deploy server builds a small object with the same shape from a bundle.
 */
export interface ProjectLike {
  readonly root: string;
  readonly manifest: ProjectManifest;
  module(name: string): ModuleManifest | undefined;
  moduleDir(m: ModuleManifest): string;
  moduleFor(rel: string): ModuleManifest | undefined;
  runDir(name: string): string;
  resolve(rel: string): string;
  on(event: "change", cb: (paths: string[]) => void): unknown;
  on(event: "manifest", cb: (m: ProjectManifest) => void): unknown;
}
