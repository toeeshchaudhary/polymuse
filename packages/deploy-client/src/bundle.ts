/**
 * Packing a project for upload: pick the files a build needs, describe the target, hash it.
 *
 * The archive is source only — `node_modules`, build output, data and VCS folders are
 * rebuilt or recreated on the server. `deploy.json` travels beside the archive as a
 * multipart field, so the bytes on disk stay exactly what the user has.
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { c as createTar } from "tar";
import type { DeployTarget, TargetCandidate } from "./types";

/** Folders that are rebuilt, regenerated or meaningless to a server build. */
const IGNORED = new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".cache",
  ".parcel-cache",
  "coverage",
  ".polymuse",
  "data",
  ".venv",
  "venv",
  "__pycache__",
  "bin",
  "obj",
  "vendor",
  ".idea",
  ".vscode",
  ".DS_Store"
]);

const IGNORED_FILE = /^(\.DS_Store|Thumbs\.db|.*\.log|npm-debug\.log.*)$/;
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 5000;

const RUNTIME_OF: Record<string, string> = {
  python: "python",
  typescript: "nodejs",
  javascript: "nodejs",
  java: "jvm",
  csharp: "netcore",
  php: "php",
  ruby: "ruby"
};

export interface BundleManifest {
  format: 1;
  project: string;
  target: DeployTarget;
  app?: {
    dir: string;
    build?: { cmd: string; args: string[] };
    start: { cmd: string; args: string[] };
    port: number;
    health: string;
  };
  workflows: string[];
  modules: { name: string; language: string; runtime: string }[];
  env: Record<string, string>;
  hash: string;
}

export interface PackedBundle {
  /** gzip'd tar of the source files. */
  buffer: Buffer;
  manifest: BundleManifest;
  files: string[];
  bytes: number;
}

interface ProjectFile {
  rel: string;
  size: number;
}

export class BundleError extends Error {
  constructor(
    readonly code: "bundle_too_large" | "bundle_invalid",
    message: string
  ) {
    super(message);
  }
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export interface ProjectSummary {
  name: string;
  modules: { name: string; dir: string; language: string }[];
  workflows: string[];
  apps: string[];
}

/** What the project contains, from `polymuse.json` plus what is on disk. */
export function summarizeProject(root: string): ProjectSummary {
  const manifest = readJson<{ name?: string; modules?: ProjectSummary["modules"] }>(path.join(root, "polymuse.json"));
  if (!manifest) throw new BundleError("bundle_invalid", "This folder has no polymuse.json. Open a Polymuse project first.");
  const wfDir = path.join(root, "workflows");
  const workflows = existsSync(wfDir)
    ? readdirSync(wfDir)
        .filter((f) => f.endsWith(".polymuse.json"))
        .map((f) => f.slice(0, -".polymuse.json".length))
        .sort()
    : [];
  const appsDir = path.join(root, "apps");
  const apps = existsSync(appsDir)
    ? readdirSync(appsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(path.join(appsDir, d.name, "package.json")))
        .map((d) => d.name)
        .sort()
    : [];
  return { name: manifest.name || path.basename(root), modules: manifest.modules ?? [], workflows, apps };
}

/** Everything deployable in the project, for a picker. */
export function resolveTargets(root: string): TargetCandidate[] {
  const p = summarizeProject(root);
  const out: TargetCandidate[] = p.apps.map((name) => ({ kind: "app" as const, name, detail: appDetail(root, name) }));
  for (const name of p.workflows) out.push({ kind: "workflow", name, detail: "Workflow form" });
  return out;
}

function appDetail(root: string, name: string): string {
  const pkg = readJson<{ dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>(
    path.join(root, "apps", name, "package.json")
  );
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const bits: string[] = [];
  if (deps.react) bits.push("React");
  if (deps.vue) bits.push("Vue");
  if (deps.svelte) bits.push("Svelte");
  if (deps.express) bits.push("Express");
  if (deps.fastify) bits.push("Fastify");
  return bits.length ? bits.join(" + ") : "App";
}

/** Pick the only target, or throw with the list when the choice is ambiguous. */
export function singleTarget(root: string): DeployTarget {
  const all = resolveTargets(root);
  const apps = all.filter((t) => t.kind === "app");
  if (apps.length === 1) return { kind: "app", name: apps[0].name };
  if (!all.length) throw new BundleError("bundle_invalid", "This project has no apps or workflows to deploy.");
  if (all.length === 1) return { kind: all[0].kind, name: all[0].name };
  throw new BundleError(
    "bundle_invalid",
    `Choose a target: ${all.map((t) => `${t.kind}:${t.name}`).join(", ")}`
  );
}

function walk(root: string, relDir: string, into: ProjectFile[]) {
  const abs = path.join(root, relDir);
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    if (IGNORED.has(entry.name) || IGNORED_FILE.test(entry.name)) continue;
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    const full = path.join(root, rel);
    let st;
    try {
      st = statSync(full); // follows symlinks; a link out of the project is skipped below
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (rel === ".git") continue;
      walk(root, rel, into);
    } else if (st.isFile()) {
      const real = path.resolve(full);
      if (!real.startsWith(path.resolve(root) + path.sep)) continue;
      into.push({ rel, size: st.size });
    }
    if (into.length > MAX_FILES) throw new BundleError("bundle_too_large", `This project has more than ${MAX_FILES.toLocaleString()} files. Exclude a folder or deploy a smaller app.`);
  }
}

function selectFiles(root: string, target: DeployTarget, summary: ProjectSummary): ProjectFile[] {
  const files: ProjectFile[] = [];
  const add = (rel: string) => {
    if (existsSync(path.join(root, rel))) files.push({ rel, size: statSync(path.join(root, rel)).size });
  };
  add("polymuse.json");
  add("package.json");
  add("package-lock.json");
  add("pnpm-lock.yaml");
  for (const m of summary.modules) walk(root, m.dir, files);
  for (const wf of summary.workflows) add(`workflows/${wf}.polymuse.json`);
  if (target.kind === "app") walk(root, `apps/${target.name}`, files);
  // A file can be reached twice (a module inside an app); keep one of each.
  const seen = new Set<string>();
  return files.filter((f) => (seen.has(f.rel) ? false : (seen.add(f.rel), true))).sort((a, b) => a.rel.localeCompare(b.rel));
}

async function hashFiles(root: string, files: ProjectFile[]): Promise<string> {
  const hash = createHash("sha256");
  for (const f of files) {
    hash.update(f.rel);
    hash.update("\0");
    hash.update(String(f.size));
    hash.update("\0");
    await new Promise<void>((resolve, reject) => {
      const s = createReadStream(path.join(root, f.rel));
      s.on("data", (c: Buffer) => hash.update(c));
      s.on("error", reject);
      s.on("end", () => resolve());
    });
  }
  return hash.digest("hex");
}

async function tarFiles(root: string, files: string[]): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    const stream = createTar({ cwd: root, portable: true, noMtime: true, follow: true }, files);
    stream.on("data", (c: Buffer) => chunks.push(c));
    stream.on("error", reject);
    stream.on("end", () => resolve());
  });
  return gzipSync(Buffer.concat(chunks), { level: 6 });
}

export interface PackOptions {
  root: string;
  target?: DeployTarget;
  env?: Record<string, string>;
}

/** Pack one target. Throws BundleError with a code the UI can show. */
export async function packProject(opts: PackOptions): Promise<PackedBundle> {
  const root = path.resolve(opts.root);
  const summary = summarizeProject(root);
  const target = opts.target ?? singleTarget(root);
  if (target.kind === "app" && !summary.apps.includes(target.name)) {
    throw new BundleError("bundle_invalid", `There is no app called ${target.name}.`);
  }
  if (target.kind === "workflow" && !summary.workflows.includes(target.name)) {
    throw new BundleError("bundle_invalid", `There is no workflow called ${target.name}.`);
  }

  const manifest: BundleManifest = {
    format: 1,
    project: summary.name,
    target,
    workflows: target.kind === "workflow" ? [target.name] : summary.workflows,
    modules: summary.modules.map((m) => ({ name: m.name, language: m.language, runtime: RUNTIME_OF[m.language] ?? "nodejs" })),
    env: opts.env ?? {},
    hash: ""
  };

  if (target.kind === "app") {
    const pkg = readJson<{ scripts?: Record<string, string> }>(path.join(root, "apps", target.name, "package.json"));
    const scripts = pkg?.scripts ?? {};
    const start = scripts.start ? "start" : scripts.preview ? "preview" : "dev";
    manifest.app = {
      dir: `apps/${target.name}`,
      ...(scripts.build ? { build: { cmd: "npm", args: ["run", "build"] } } : {}),
      start: { cmd: "npm", args: ["run", start] },
      port: 3000,
      health: scripts.start || scripts.preview ? "/" : "/"
    };
  }

  const selected = selectFiles(root, target, summary);
  const total = selected.reduce((n, f) => n + f.size, 0);
  if (total > MAX_BYTES) throw new BundleError("bundle_too_large", `This target is ${(total / 1024 / 1024).toFixed(1)} MB; the limit is ${MAX_BYTES / 1024 / 1024} MB.`);
  if (!selected.length) throw new BundleError("bundle_invalid", "There are no files to deploy.");

  manifest.hash = await hashFiles(root, selected);
  const buffer = await tarFiles(root, selected.map((f) => f.rel));
  return { buffer, manifest, files: selected.map((f) => f.rel), bytes: total };
}
