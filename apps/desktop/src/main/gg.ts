/**
 * Desktop wrapper around `@polymuse/runtime`'s gg locator: adds the Electron data folder
 * and the user's `ggPath` setting, and caches the result until it changes.
 */
import { app } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";
import type { GgInfo } from "@polymuse/ide-protocol";
import { locateGg as locate, installGg as install } from "@polymuse/runtime";
import { getSettings, updateSettings } from "./settings";

export function managedDir() {
  return path.join(app.getPath("userData"), "gg");
}

let cached: GgInfo | null = null;

export async function locateGg(force = false): Promise<GgInfo> {
  if (cached && !force) return cached;
  cached = await locate({ managedDir: managedDir(), configured: getSettings().ggPath, homeTools: true });
  return cached;
}

export async function setGgPath(p: string | null): Promise<GgInfo> {
  if (p && !existsSync(p)) throw new Error(`No file at ${p}`);
  updateSettings({ ggPath: p });
  return locateGg(true);
}

export async function installGg(progress: (msg: string) => void): Promise<GgInfo> {
  const info = await install(managedDir(), progress);
  cached = info;
  return info;
}
