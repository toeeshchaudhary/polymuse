/**
 * Unpacking and building a release inside the container.
 *
 * A release is immutable: `/data/apps/<slug>/releases/<hash>` holds the sources and the
 * build output. The same bundle always produces the same hash, so re-deploying unchanged
 * code skips both the upload work and the build.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { x as extractTar } from "tar";
import type { BundleManifest } from "@polymuse/deploy-client";
import { LANGUAGES, refreshPath } from "@polymuse/runtime";
import { appsDir, config, npmCache } from "./config";
import { BuildError, npmFailure } from "./errors";

export interface BuildHooks {
  /** A user-facing step, e.g. "Installing packages". */
  progress(message: string, percent?: number): void;
  /** Raw output for the log view. */
  log(line: string): void;
}

export interface BuiltRelease {
  dir: string;
  hash: string;
  bytes: number;
  cached: boolean;
}

interface Step {
  code: number;
  lines: string[];
}

function run(cmd: string, args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; onLine?: (l: string) => void; timeoutMs?: number }): Promise<Step> {
  const lines: string[] = [];
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env, FORCE_COLOR: "0", NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    const push = (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split(/\r?\n/)) {
        if (!line.trim()) continue;
        lines.push(line);
        if (lines.length > 2000) lines.splice(0, lines.length - 2000);
        opts.onLine?.(line);
      }
    };
    child.stdout?.on("data", push);
    child.stderr?.on("data", push);
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          push(Buffer.from(`\n[took longer than ${Math.round(opts.timeoutMs! / 1000)}s; stopping]\n`));
          child.kill("SIGTERM");
        }, opts.timeoutMs)
      : null;
    child.on("error", (e) => push(Buffer.from(`\n${e.message}\n`)));
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, lines });
    });
  });
}

async function hashTree(root: string): Promise<{ hash: string; bytes: number }> {
  const files: { rel: string; size: number }[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".polymuse" || entry.name === "logs") continue;
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(next);
      else if (entry.isFile()) files.push({ rel: next, size: statSync(path.join(root, next)).size });
    }
  };
  walk("");
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  const hash = createHash("sha256");
  let bytes = 0;
  for (const f of files) {
    hash.update(f.rel).update("\0").update(String(f.size)).update("\0").update(readFileSync(path.join(root, f.rel)));
    bytes += f.size;
  }
  return { hash: hash.digest("hex"), bytes };
}

function checkRuntime(language: string) {
  const spec = LANGUAGES[language as keyof typeof LANGUAGES];
  if (!spec) throw new BuildError("runtime_missing", `The server can't build ${language} modules yet.`);
  return spec;
}

async function ensureModuleToolchains(manifest: BundleManifest) {
  await refreshPath();
  for (const m of manifest.modules) {
    const spec = checkRuntime(m.language);
    const check = await spec.check();
    if (!check.ok) throw new BuildError("runtime_missing", `${m.language} isn't available in the deploy container: ${check.detail}`, { log: check.detail });
  }
}

/**
 * Extract, install, build modules, build the app. Throws BuildError; every success path
 * returns the release folder.
 */
export async function buildRelease(slug: string, manifest: BundleManifest, bundlePath: string, hooks: BuildHooks): Promise<BuiltRelease> {
  const releases = path.join(appsDir(), slug, "releases");
  mkdirSync(releases, { recursive: true });
  const staging = path.join(releases, `.build-${process.pid}-${Date.now()}`);
  mkdirSync(staging, { recursive: true });

  try {
    hooks.progress("Unpacking", 10);
    await extractTar({ file: bundlePath, cwd: staging, gzip: true, preserveOwner: false });
    const { hash, bytes } = await hashTree(staging);
    const dir = path.join(releases, hash);
    if (existsSync(dir)) {
      rmSync(staging, { recursive: true, force: true });
      hooks.log(`release ${hash.slice(0, 8)} is already built`);
      return { dir, hash, bytes, cached: true };
    }
    renameSync(staging, dir);
    // The bundle's own description travels with the release (polymuse.json has modules only).
    writeFileSync(path.join(dir, "deploy.json"), JSON.stringify(manifest, null, 2) + "\n");

    await ensureModuleToolchains(manifest);

    const appDir = manifest.app ? path.join(dir, manifest.app.dir) : null;
    if (manifest.app && appDir) {
      if (!existsSync(path.join(appDir, "package.json"))) {
        throw new BuildError("bundle_invalid", `${manifest.app.dir}/package.json is missing.`, { log: "" });
      }
      hooks.progress("Installing packages", 35);
      const install = await run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], {
        cwd: appDir,
        env: { npm_config_cache: npmCache(), npm_config_fund: "false", npm_config_audit: "false" },
        onLine: hooks.log,
        timeoutMs: 15 * 60_000
      });
      if (install.code !== 0) throw npmFailure(appDir, install.lines);
    }

    for (const m of manifest.modules) {
      const spec = checkRuntime(m.language);
      const moduleDir = path.join(dir, "modules", m.name);
      if (!existsSync(moduleDir)) {
        hooks.log(`module ${m.name}: not in the bundle, skipped`);
        continue;
      }
      // Some languages need no build (Python, PHP, Ruby): the source is the artifact.
      if (!spec.build) continue;
      hooks.progress(`Building ${m.name}`, 55);
      try {
        await spec.build(moduleDir, (line) => hooks.log(`[${m.name}] ${line}`));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        for (const line of message.split(/\r?\n/)) hooks.log(`[${m.name}] ${line}`);
        const lines = message.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const reason = lines.find((l) => /\berror\b/i.test(l)) ?? lines[lines.length - 1] ?? "unknown error";
        const tsc = /([\w./-]+\.tsx?)\((\d+),\d+\):\s*error\s+TS\d+:\s*(.+)/.exec(message);
        throw new BuildError("module_build_failed", `${m.name}: ${tsc ? tsc[3] : reason}`, {
          ...(tsc ? { file: `modules/${m.name}/${tsc[1]}`, line: Number(tsc[2]) } : {}),
          log: lines.slice(-20).join("\n")
        });
      }
    }

    if (manifest.app?.build) {
      hooks.progress("Building the app", 75);
      const started = Date.now();
      const build = await run("npm", ["run", "build"], { cwd: appDir!, onLine: hooks.log, timeoutMs: 15 * 60_000 });
      if (build.code !== 0) {
        const text = build.lines.join("\n");
        const tsc = /([\w./-]+\.tsx?)\((\d+),\d+\):\s*error\s+TS\d+:\s*(.+)/.exec(text);
        if (tsc) {
          throw new BuildError("tsc_error", `${tsc[3]}`, { file: relToProject(dir, path.resolve(appDir!, tsc[1])), line: Number(tsc[2]), log: build.lines.slice(-25).join("\n") });
        }
        throw new BuildError("app_build_failed", `The build failed after ${Math.round((Date.now() - started) / 1000)}s.`, { log: build.lines.slice(-25).join("\n") });
      }
      hooks.log(`build finished in ${Math.round((Date.now() - started) / 1000)}s`);
    }

    hooks.progress("Packaging", 90);
    return { dir, hash, bytes, cached: false };
  } catch (e) {
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true });
    throw e;
  }
}

/** Project-relative path for a compiler message ("apps/invoice/src/App.tsx"). */
function relToProject(releaseDir: string, file: string): string {
  const i = file.indexOf("/apps/");
  if (i >= 0) return file.slice(i + 1);
  return file.startsWith(releaseDir) ? path.relative(releaseDir, file).split(path.sep).join("/") : file;
}

/** Write an uploaded tarball into the data volume; returns its path. */
export async function saveUpload(stream: NodeJS.ReadableStream, name: string): Promise<string> {
  const dir = path.join(config.dataDir, "uploads");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${path.basename(name).replace(/[^\w.-]/g, "_")}`);
  await pipeline(stream, createWriteStream(file));
  return file;
}
