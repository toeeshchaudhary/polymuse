/** The list of deployments and their logs. Persisted as one JSON file in the data volume. */
import { EventEmitter } from "node:events";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DeployError, DeployEvent, DeployPhase, Deployment, DeployTarget } from "@polymuse/deploy-client";
import { appsDir, config, publicUrl } from "./config";

const LOG_LIMIT = 2000;
const RELEASE_KEEP = 5;

export interface Release {
  hash: string;
  dir: string;
  createdAt: string;
  bytes: number;
}

export interface AppRecord {
  slug: string;
  target: DeployTarget;
  status: "queued" | "building" | "starting" | "live" | "stopped" | "failed";
  phase: DeployPhase;
  hash: string;
  createdAt: string;
  updatedAt: string;
  releases: Release[];
  env: Record<string, string>;
  error?: DeployError;
  /** Filled in by the runner while the app is up. */
  port?: number;
  pid?: number;
}

const RESERVED = new Set(["www", "api", "deploy", "admin", "app", "localhost", "__pm"]);

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "app"
  );
}

export class Store extends EventEmitter {
  readonly file = path.join(config.dataDir, "state.json");
  readonly dataDir = config.dataDir;
  private apps = new Map<string, AppRecord>();
  private logs = new Map<string, string[]>();

  load() {
    try {
      const saved = JSON.parse(readFileSync(this.file, "utf8")) as { apps?: AppRecord[] };
      for (const a of saved.apps ?? []) {
        // Anything mid-build when the container stopped is no longer building.
        if (a.status === "building" || a.status === "queued") a.status = "stopped";
        a.phase = a.status === "live" ? "live" : "stopped";
        this.apps.set(a.slug, a);
      }
    } catch {
      /* first boot */
    }
  }

  save() {
    const dir = path.dirname(this.file);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(this.file, JSON.stringify({ apps: [...this.apps.values()] }, null, 2));
  }

  list(): AppRecord[] {
    return [...this.apps.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  get(slug: string): AppRecord | undefined {
    return this.apps.get(slug);
  }

  /** A free slug based on the target name: invoice, invoice-2, … */
  allocateSlug(want: string, reuse?: string): string {
    const base = RESERVED.has(slugify(want)) ? `${slugify(want)}-app` : slugify(want);
    if (reuse && this.apps.has(reuse)) return reuse;
    if (!this.apps.has(base)) return base;
    for (let i = 2; i < 1000; i++) if (!this.apps.has(`${base}-${i}`)) return `${base}-${i}`;
    return `${base}-${Date.now().toString(36)}`;
  }

  upsert(record: AppRecord) {
    this.apps.set(record.slug, record);
    this.save();
    this.emit("change", record);
  }

  delete(slug: string) {
    this.apps.delete(slug);
    this.logs.delete(slug);
    this.save();
  }

  /** Append a log line, keeping a ring buffer in memory and a file on disk. */
  log(slug: string, line: string) {
    const text = line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r$/, "");
    if (!text.trim()) return;
    let lines = this.logs.get(slug);
    if (!lines) {
      lines = [];
      this.logs.set(slug, lines);
    }
    lines.push(text);
    if (lines.length > LOG_LIMIT) lines.splice(0, lines.length - LOG_LIMIT);
    try {
      const dir = path.join(appsDir(), slug, "logs");
      mkdirSync(dir, { recursive: true });
      appendFileSync(path.join(dir, "current.log"), text + "\n");
    } catch {
      /* logging must never break a deploy */
    }
    this.emit("log", slug, text);
  }

  tail(slug: string, n = 500): string {
    return (this.logs.get(slug) ?? []).slice(-n).join("\n");
  }

  clearLogs(slug: string) {
    this.logs.set(slug, []);
    try {
      writeFileSync(path.join(appsDir(), slug, "logs", "current.log"), "");
    } catch {
      /* no file yet */
    }
  }

  event(slug: string, phase: DeployPhase, message: string, extra: { progress?: number; error?: DeployError } = {}) {
    const e: DeployEvent = { slug, phase, message, ...extra };
    this.emit("event", e);
  }

  /** Bump the record's phase and notify. */
  setPhase(record: AppRecord, phase: DeployPhase, message: string, extra: { progress?: number; error?: DeployError } = {}) {
    record.phase = phase;
    record.updatedAt = new Date().toISOString();
    if (extra.error) record.error = extra.error;
    if (phase === "failed") record.status = "failed";
    this.upsert(record);
    this.event(record.slug, phase, message, extra);
  }

  toDeployment(a: AppRecord): Deployment {
    return {
      slug: a.slug,
      target: a.target,
      status: a.status,
      phase: a.phase,
      url: a.status === "live" ? publicUrl(a.slug) : publicUrl(a.slug),
      hash: a.hash,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      releases: a.releases.map((r) => ({ hash: r.hash, createdAt: r.createdAt, bytes: r.bytes })),
      ...(a.error ? { error: a.error } : {}),
      ready: a.status === "live" || a.status === "failed" || a.status === "stopped"
    };
  }

  /** Move a release to the front, dropping ones older than RELEASE_KEEP. */
  addRelease(record: AppRecord, release: Release) {
    record.releases = [release, ...record.releases.filter((r) => r.hash !== release.hash)];
    const dropped = record.releases.splice(RELEASE_KEEP);
    return dropped;
  }
}
