/**
 * Locating and installing Graftcode Gateway (`gg`).
 *
 * Search order: configured path → $POLYMUSE_GG → PATH → managed install → ~/tools/gg.
 * Installing downloads the latest release asset for this OS from
 * github.com/grft-dev/graftcode-gateway into a caller-provided directory.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, createWriteStream, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import type { GgInfo } from "@polymuse/ide-protocol";

const RELEASES = "https://api.github.com/repos/grft-dev/graftcode-gateway/releases/latest";
export const GG_EXE = process.platform === "win32" ? "gg.exe" : "gg";

export interface LocateGgOptions {
  /** Where managed downloads live (desktop: userData/gg, server: /opt/gg). */
  managedDir: string;
  /** A user-chosen executable from settings. */
  configured?: string | null;
  /** Also search ~/tools/gg (the desktop's developer-friendly fallback). */
  homeTools?: boolean;
}

function run(cmd: string, args: string[], timeout = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve(String(stdout));
    });
  });
}

/** Find gg.exe under a folder (release archives nest it under bin/). */
function findExe(dir: string, depth = 3): string | undefined {
  if (!existsSync(dir)) return undefined;
  const direct = path.join(dir, GG_EXE);
  if (existsSync(direct)) return direct;
  if (depth === 0) return undefined;
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      const hit = findExe(p, depth - 1);
      if (hit) return hit;
    }
  }
  return undefined;
}

async function onPath(): Promise<string | undefined> {
  try {
    const out = await run(process.platform === "win32" ? "where" : "which", ["gg"]);
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return first && existsSync(first) ? first : undefined;
  } catch {
    return undefined;
  }
}

async function versionOf(exe: string): Promise<string | undefined> {
  // gg has no --version flag; the startup banner prints "Gateway x.y.z". The archive
  // folder name or release tag is the reliable source, so read it from the help text
  // when present, otherwise leave it blank.
  try {
    const out = await run(exe, ["--help"], 10_000);
    return /Gateway\s+(\d+\.\d+\.\d+)/.exec(out)?.[1];
  } catch {
    return undefined;
  }
}

export async function locateGg(opts: LocateGgOptions): Promise<GgInfo> {
  const candidates: Array<[GgInfo["source"], string | undefined]> = [
    ["settings", opts.configured ?? undefined],
    ["env", process.env.POLYMUSE_GG],
    ["path", await onPath()],
    ["managed", findExe(opts.managedDir)],
    ...(opts.homeTools ? ([["tools", findExe(path.join(os.homedir(), "tools", "gg"))]] as Array<[GgInfo["source"], string | undefined]>) : [])
  ];
  for (const [source, p] of candidates) {
    if (p && existsSync(p)) return { path: p, source, version: await versionOf(p) };
  }
  return { source: "none" };
}

function assetName(): string {
  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  if (process.platform === "win32") return `gg_windows_${arch}.zip`;
  if (process.platform === "darwin") return `gg_macos_${process.arch === "arm64" ? "arm64" : "x86_64"}.tar.gz`;
  return `gg_linux_${arch}.tar.gz`;
}

export async function installGg(managedDir: string, progress: (msg: string) => void): Promise<GgInfo> {
  const want = assetName();
  progress("Looking up the latest Graftcode Gateway release…");
  const rel = (await (await fetch(RELEASES, { headers: { accept: "application/vnd.github+json", "user-agent": "polymuse" } })).json()) as {
    tag_name?: string;
    assets?: Array<{ name: string; browser_download_url: string; size: number }>;
  };
  const asset = rel.assets?.find((a) => a.name === want);
  if (!asset) throw new Error(`Release ${rel.tag_name ?? "?"} has no ${want}. Download gg manually and set its path.`);

  const dl = path.join(managedDir, "download");
  mkdirSync(dl, { recursive: true });
  const archive = path.join(dl, asset.name);
  progress(`Downloading ${asset.name} (${(asset.size / 1e6).toFixed(1)} MB, ${rel.tag_name})…`);
  const res = await fetch(asset.browser_download_url, { headers: { "user-agent": "polymuse" } });
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(archive));

  progress("Extracting…");
  const target = path.join(managedDir, rel.tag_name ?? "latest");
  mkdirSync(target, { recursive: true });
  // bsdtar ships with Windows 10+ and extracts .zip as well as .tar.gz.
  await run("tar", ["-xf", archive, "-C", target], 120_000);
  const exe = findExe(target);
  if (!exe) throw new Error("The archive did not contain a gg executable");
  if (process.platform !== "win32") await run("chmod", ["+x", exe]);
  progress(`Installed ${rel.tag_name} at ${exe}`);
  return locateGg({ managedDir });
}
