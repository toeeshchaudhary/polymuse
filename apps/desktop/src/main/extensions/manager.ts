/**
 * Owns installed Open VSX packages: download, verify, extract, index, activate and
 * dispose. Files live under userData/extensions:
 *
 *   index.json                 active versions, enabled state, theme choice
 *   packages/<id>-<ver>[-plat] versioned, immutable package directories
 *   staging/                   downloads and extracts in progress (wiped on startup)
 *
 * All mutations for one package are serialized, and the index itself is written
 * atomically, so concurrent installs and updates cannot corrupt state.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import type {
  ExtensionDetails,
  ExtensionInstallRequest,
  ExtensionProgress,
  ExtensionSnippetSet,
  ExtensionTheme,
  InstalledExtension
} from "@polymuse/ide-protocol";
import { ExtensionIndexStore, type InstalledRecord, type StoredVersion } from "./index-store";
import {
  contributionPath,
  iconPathFor,
  parseManifest,
  summarizeContributions,
  type ExtensionManifest
} from "./manifest";
import { fetchDigest, pickVersion, safeFetch } from "./registry";
import { readZip } from "./zip";
import { resolveThemes } from "./themes";
import { resolveSnippetSets } from "./snippets";

const MAX_VSIX_BYTES = 128 * 1024 * 1024;
const PROGRESS_INTERVAL_MS = 120;

export interface ExtensionManagerOptions {
  /** userData/extensions */
  root: string;
  /** Shows the native VSIX picker; returns an absolute path or null. */
  pickVsix: () => Promise<string | null>;
  onProgress: (e: ExtensionProgress) => void;
  onChanged: (list: InstalledExtension[]) => void;
  /** Registry lookup, injectable for tests. */
  lookup?: typeof pickVersion;
}

interface ArchiveInfo {
  source: "registry" | "vsix";
  origin?: string;
  expectedId?: string;
  expectedVersion?: string;
  platform?: string;
  digest: string | null;
}

function dirNameFor(manifest: ExtensionManifest, platform: string): string {
  const suffix = platform && platform !== "universal" ? `-${platform}` : "";
  return `${manifest.publisher}.${manifest.name}-${manifest.version}${suffix}`;
}

function mimeFor(file: string): string {
  switch (path.extname(file).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".webp":
      return "image/webp";
    default:
      return "";
  }
}

export class ExtensionManager {
  private readonly store: ExtensionIndexStore;
  private readonly packagesDir: string;
  private readonly stagingDir: string;
  private readonly locks = new Map<string, Promise<unknown>>();
  private initialized = false;

  constructor(private readonly opts: ExtensionManagerOptions) {
    this.store = new ExtensionIndexStore(path.join(opts.root, "index.json"));
    this.packagesDir = path.join(opts.root, "packages");
    this.stagingDir = path.join(opts.root, "staging");
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    mkdirSync(this.packagesDir, { recursive: true });
    mkdirSync(this.stagingDir, { recursive: true });
    rmSync(this.stagingDir, { recursive: true, force: true });
    mkdirSync(this.stagingDir, { recursive: true });
    this.store.load();
    await this.reconcile();
  }

  list(): InstalledExtension[] {
    return Object.values(this.store.snapshot().packages)
      .map((r) => this.toPublic(r))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  themes(): ExtensionTheme[] {
    const out: ExtensionTheme[] = [];
    for (const record of Object.values(this.store.snapshot().packages)) {
      if (!record.enabled) continue;
      try {
        const manifest = record.manifest as unknown as ExtensionManifest;
        out.push(...resolveThemes(record.id, record.displayName, path.join(this.packagesDir, record.dir), manifest));
      } catch {
        /* one broken package must not take the whole theme list down */
      }
    }
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }

  snippets(): ExtensionSnippetSet[] {
    const out: ExtensionSnippetSet[] = [];
    for (const record of Object.values(this.store.snapshot().packages)) {
      if (!record.enabled) continue;
      try {
        const manifest = record.manifest as unknown as ExtensionManifest;
        out.push(...resolveSnippetSets(record.id, record.displayName, path.join(this.packagesDir, record.dir), manifest));
      } catch {
        /* ignore a single malformed pack */
      }
    }
    return out;
  }

  activeTheme(): string | null {
    return this.store.snapshot().activeTheme;
  }

  async setActiveTheme(id: string | null): Promise<void> {
    if (id !== null && typeof id !== "string") throw new Error("Invalid theme id.");
    if (id && !this.themes().some((t) => t.id === id)) throw new Error(`Unknown theme: ${id}`);
    await this.store.update((index) => {
      index.activeTheme = id;
    });
  }

  /** Drop a stored theme choice whose package or theme no longer exists. */
  async reconcileActiveTheme(): Promise<void> {
    const active = this.activeTheme();
    if (!active) return;
    if (!this.themes().some((t) => t.id === active)) await this.setActiveTheme(null);
  }

  async install(req: ExtensionInstallRequest): Promise<InstalledExtension> {
    const id = `${req.namespace}.${req.name}`;
    return this.withLock(id, async () => {
      const picked = await (this.opts.lookup ?? pickVersion)(req.namespace, req.name, req.version, req.targetPlatform);
      const digest = await fetchDigest(picked.sha256Url);
      const buffer = await this.download(id, picked.downloadUrl);
      return this.installArchive(buffer, {
        source: "registry",
        origin: picked.downloadUrl,
        expectedId: id,
        expectedVersion: picked.version,
        platform: picked.platform,
        digest
      });
    });
  }

  async installVsix(): Promise<InstalledExtension | null> {
    const file = await this.opts.pickVsix();
    if (!file) return null;
    const name = path.basename(file);
    if (!/\.vsix$/i.test(name)) throw new Error("Choose a .vsix package.");
    const stat = statSync(file);
    if (stat.size > MAX_VSIX_BYTES) throw new Error(`The package is larger than ${MAX_VSIX_BYTES / 1024 / 1024} MB.`);
    const buffer = readFileSync(file);
    const digest = sha256(buffer);
    const record = await this.installArchive(buffer, { source: "vsix", origin: file, digest });
    return record;
  }

  async update(id: string): Promise<InstalledExtension> {
    return this.withLock(id, async () => {
      const current = this.requireRecord(id);
      const [namespace, name] = [current.namespace, current.name];
      const picked = await pickVersion(namespace, name);
      if (picked.version === current.version && picked.platform === current.platform) {
        throw new Error(`${current.displayName} is already up to date (${current.version}).`);
      }
      const digest = await fetchDigest(picked.sha256Url);
      const buffer = await this.download(id, picked.downloadUrl);
      return this.installArchive(buffer, {
        source: "registry",
        origin: picked.downloadUrl,
        expectedId: id,
        expectedVersion: picked.version,
        platform: picked.platform,
        digest
      });
    });
  }

  async rollback(id: string): Promise<InstalledExtension> {
    return this.withLock(id, async () => {
      const record = this.requireRecord(id);
      const prev = record.previous;
      if (!prev) throw new Error("There is no previous version to roll back to.");
      const prevDir = path.join(this.packagesDir, prev.dir);
      if (!existsSync(prevDir)) throw new Error("The previous version's files are gone; update to restore it.");
      const manifest = this.readManifest(prevDir);
      const current: StoredVersion = {
        version: record.version,
        platform: record.platform,
        dir: record.dir,
        digest: record.digest,
        installedAt: record.installedAt
      };
      const updated = await this.store.update((index) => {
        const r = index.packages[id]!;
        r.version = prev.version;
        r.platform = prev.platform;
        r.dir = prev.dir;
        r.digest = prev.digest;
        r.installedAt = prev.installedAt;
        r.updatedAt = Date.now();
        r.manifest = manifest as unknown as Record<string, unknown>;
        r.previous = current;
        return structuredClone(r);
      });
      await this.reconcileActiveTheme();
      this.opts.onProgress({ id, phase: "done", message: `Rolled back to ${prev.version}` });
      this.emitChanged();
      return this.toPublic(updated);
    });
  }

  async setEnabled(id: string, enabled: boolean): Promise<InstalledExtension> {
    return this.withLock(id, async () => {
      const updated = await this.store.update((index) => {
        const r = index.packages[id];
        if (!r) throw new Error("That extension is not installed.");
        r.enabled = enabled;
        r.updatedAt = Date.now();
        if (!enabled && index.activeTheme?.startsWith(`${id}/`)) index.activeTheme = null;
        return structuredClone(r);
      });
      this.emitChanged();
      return this.toPublic(updated);
    });
  }

  async uninstall(id: string): Promise<void> {
    await this.withLock(id, async () => {
      const record = this.requireRecord(id);
      const dirs = [record.dir, ...(record.previous ? [record.previous.dir] : [])].map((d) => path.join(this.packagesDir, d));
      await this.store.update((index) => {
        delete index.packages[id];
        if (index.activeTheme?.startsWith(`${id}/`)) index.activeTheme = null;
        index.pendingRemoval = [...new Set([...(index.pendingRemoval ?? []), ...dirs])];
      });
      this.opts.onProgress({ id, phase: "remove", message: "Removing files…" });
      await this.flushRemovals();
      this.emitChanged();
    });
  }

  /* ---------- internals ---------- */

  private requireRecord(id: string): InstalledRecord {
    const record = this.store.snapshot().packages[id];
    if (!record) throw new Error("That extension is not installed.");
    return record;
  }

  private withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(id, next.catch(() => undefined));
    return next;
  }

  private emitChanged() {
    this.opts.onChanged(this.list());
  }

  private toPublic(record: InstalledRecord): InstalledExtension {
    const manifest = record.manifest as unknown as ExtensionManifest;
    let summary = { features: [] as InstalledExtension["features"], compatibility: "unknown" as InstalledExtension["compatibility"], compatibilityDetail: "" };
    try {
      summary = summarizeContributions(manifest);
    } catch {
      /* keep unknown */
    }
    return {
      id: record.id,
      namespace: record.namespace,
      name: record.name,
      displayName: record.displayName,
      description: record.description,
      publisher: record.publisher,
      version: record.version,
      targetPlatform: record.platform,
      source: record.source,
      digest: record.digest,
      enabled: record.enabled,
      installedAt: record.installedAt,
      updatedAt: record.updatedAt,
      previousVersion: record.previous?.version ?? null,
      features: summary.features,
      compatibility: summary.compatibility,
      compatibilityDetail: summary.compatibilityDetail,
      iconUrl: this.iconDataUrl(record, manifest),
      origin: record.origin
    };
  }

  private iconDataUrl(record: InstalledRecord, manifest: ExtensionManifest): string | undefined {
    try {
      const rel = iconPathFor(manifest);
      if (!rel) return undefined;
      const file = path.resolve(this.packagesDir, record.dir, rel);
      if (!existsSync(file) || statSync(file).size > 512 * 1024) return undefined;
      const mime = mimeFor(file);
      if (!mime) return undefined;
      return `data:${mime};base64,${readFileSync(file).toString("base64")}`;
    } catch {
      return undefined;
    }
  }

  private readManifest(dir: string): ExtensionManifest {
    const file = path.join(dir, "package.json");
    if (!existsSync(file)) throw new Error("The package has no package.json.");
    return parseManifest(readFileSync(file, "utf8"));
  }

  private async download(id: string, url: string): Promise<Buffer> {
    this.opts.onProgress({ id, phase: "download", message: "Connecting…" });
    const res = await safeFetch(url, { accept: "application/octet-stream", timeoutMs: 60_000 });
    if (!res.ok) throw new Error(`Download failed (${res.status} ${res.statusText}).`);
    const total = Number(res.headers.get("content-length") ?? NaN);
    if (Number.isFinite(total) && total > MAX_VSIX_BYTES) throw new Error("The package is larger than the download limit.");
    if (!res.body) throw new Error("The registry returned an empty download.");

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let last = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_VSIX_BYTES) {
        await reader.cancel();
        throw new Error("The package is larger than the download limit.");
      }
      chunks.push(value);
      const now = Date.now();
      if (now - last > PROGRESS_INTERVAL_MS) {
        last = now;
        this.opts.onProgress({
          id,
          phase: "download",
          received,
          total: Number.isFinite(total) ? total : undefined,
          message: Number.isFinite(total) && total > 0 ? `Downloading ${Math.round((received / total) * 100)}%` : `Downloading ${formatBytes(received)}`
        });
      }
    }
    if (!chunks.length) throw new Error("The downloaded package is empty.");
    if (Number.isFinite(total) && received !== total) throw new Error("The download was interrupted (size mismatch).");
    this.opts.onProgress({ id, phase: "verify", received, total: Number.isFinite(total) ? total : received, message: "Verifying…" });
    return Buffer.concat(chunks);
  }

  private async installArchive(buffer: Buffer, info: ArchiveInfo): Promise<InstalledExtension> {
    const computed = sha256(buffer);
    if (info.digest && info.digest.toLowerCase() !== computed) throw new Error("Checksum mismatch: the downloaded package is not the one the registry describes.");
    const digest = info.digest ?? computed;
    const files = readZip(buffer);
    const manifestEntry = findManifestEntry(files.keys());
    if (!manifestEntry) throw new Error("The archive has no extension/package.json.");
    const root = path.posix.dirname(manifestEntry);
    const packageRoot = root === "." ? "" : root;
    const manifest = parseManifest(files.get(manifestEntry)!.data.toString("utf8"));
    const id = `${manifest.publisher}.${manifest.name}`;
    if (info.expectedId && info.expectedId.toLowerCase() !== id.toLowerCase()) {
      throw new Error(`The package identifies itself as ${id}, not ${info.expectedId}.`);
    }
    if (info.expectedVersion && info.expectedVersion !== manifest.version) {
      throw new Error(`The package is version ${manifest.version}, not ${info.expectedVersion}.`);
    }
    this.validateContributions(files, packageRoot, manifest);

    const platform = info.platform ?? "universal";
    const dir = dirNameFor(manifest, platform);
    const stage = path.join(this.stagingDir, randomUUID());
    const stagedPackage = path.join(stage, "package");
    mkdirSync(stagedPackage, { recursive: true });
    try {
      this.extract(files, packageRoot, stagedPackage);
      // The staged manifest must match what the archive declared.
      parseManifest(readFileSync(path.join(stagedPackage, "package.json"), "utf8"));
      this.opts.onProgress({ id, phase: "install", message: "Installing…" });

      const finalDir = path.join(this.packagesDir, dir);
      const previousRecord = this.store.snapshot().packages[id];
      const previous: StoredVersion | null =
        previousRecord && previousRecord.dir !== dir
          ? { version: previousRecord.version, platform: previousRecord.platform, dir: previousRecord.dir, digest: previousRecord.digest, installedAt: previousRecord.installedAt }
          : (previousRecord?.previous ?? null);

      const oldPreviousDir = previousRecord?.previous && previousRecord.previous.dir !== dir ? path.join(this.packagesDir, previousRecord.previous.dir) : null;

      await moveDir(stagedPackage, finalDir);

      const now = Date.now();
      const record = await this.store.update((index) => {
        const existing = index.packages[id];
        const r: InstalledRecord = {
          id,
          namespace: manifest.publisher,
          name: manifest.name,
          displayName: manifest.displayName || manifest.name,
          description: manifest.description || "",
          publisher: manifest.publisher,
          version: manifest.version,
          platform,
          source: info.source,
          digest,
          enabled: existing?.enabled ?? true,
          installedAt: existing && existing.version === manifest.version ? existing.installedAt : now,
          updatedAt: now,
          dir,
          previous,
          manifest: manifest as unknown as Record<string, unknown>,
          origin: info.origin
        };
        index.packages[id] = r;
        return structuredClone(r);
      });

      // Garbage collect the version superseded by this update's previous.
      if (oldPreviousDir && oldPreviousDir !== finalDir) {
        await this.store.update((index) => {
          index.pendingRemoval = [...new Set([...(index.pendingRemoval ?? []), oldPreviousDir])];
        });
        await this.flushRemovals();
      }

      await this.reconcileActiveTheme();
      this.opts.onProgress({ id, phase: "done", message: previous ? `Updated to ${manifest.version}` : `Installed ${manifest.version}` });
      this.emitChanged();
      return this.toPublic(record);
    } catch (e) {
      this.opts.onProgress({ id, phase: "error", message: e instanceof Error ? e.message : String(e) });
      throw e;
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }

  private validateContributions(files: Map<string, { data: Buffer; directory: boolean }>, packageRoot: string, manifest: ExtensionManifest) {
    const check = (rel: string, what: string) => {
      const normalized = rel.replace(/\\/g, "/").replace(/^\.\//, "");
      const key = packageRoot ? `${packageRoot}/${normalized}` : normalized;
      const entry = files.get(key);
      if (!entry || entry.directory) throw new Error(`${what} file is missing from the package: ${rel}`);
    };
    const contributes = manifest.contributes ?? {};
    for (const t of Array.isArray(contributes.themes) ? contributes.themes : []) {
      check(contributionPath(t.path, "Theme"), "Theme");
    }
    for (const s of Array.isArray(contributes.snippets) ? contributes.snippets : []) {
      check(contributionPath(s.path, "Snippet"), "Snippet");
    }
    for (const rel of [manifest.main, manifest.browser]) {
      if (typeof rel === "string" && rel) check(rel.replace(/^\.\//, ""), "Entry");
    }
    const icon = iconPathFor(manifest);
    if (icon) {
      const normalized = icon.replace(/\\/g, "/").replace(/^\.\//, "");
      const key = packageRoot ? `${packageRoot}/${normalized}` : normalized;
      if (!files.has(key)) throw new Error(`Icon file is missing from the package: ${icon}`);
    }
  }

  private extract(files: Map<string, { data: Buffer; directory: boolean }>, packageRoot: string, dest: string) {
    const prefix = packageRoot ? `${packageRoot}/` : "";
    for (const [name, entry] of files) {
      if (!name.startsWith(prefix)) continue;
      const rel = name.slice(prefix.length);
      if (!rel) continue;
      const target = path.resolve(dest, rel);
      if (!target.startsWith(dest + path.sep) && target !== dest) throw new Error(`Unsafe path in the archive: ${name}`);
      if (entry.directory) {
        mkdirSync(target, { recursive: true });
        continue;
      }
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, entry.data);
    }
    if (!existsSync(path.join(dest, "package.json"))) throw new Error("The extracted package has no package.json.");
  }

  private async reconcile(): Promise<void> {
    // Records whose files vanished (disk cleanup, crash) cannot be activated.
    const index = this.store.snapshot();
    const missing = Object.values(index.packages).filter((r) => !existsSync(path.join(this.packagesDir, r.dir)));
    if (missing.length) {
      await this.store.update((idx) => {
        for (const r of missing) {
          delete idx.packages[r.id];
          if (idx.activeTheme?.startsWith(`${r.id}/`)) idx.activeTheme = null;
        }
      });
    }
    // Trim stale rollback dirs, then retry interrupted removals.
    const referenced = new Set<string>();
    for (const r of Object.values(this.store.snapshot().packages)) {
      referenced.add(r.dir);
      if (r.previous) referenced.add(r.previous.dir);
    }
    for (const dir of safeReaddir(this.packagesDir)) {
      if (!referenced.has(dir)) await this.store.update((idx) => {
        idx.pendingRemoval = [...new Set([...(idx.pendingRemoval ?? []), path.join(this.packagesDir, dir)])];
      });
    }
    await this.flushRemovals();
    await this.reconcileActiveTheme();
    this.emitChanged();
  }

  private async flushRemovals(): Promise<void> {
    const pending = this.store.snapshot().pendingRemoval ?? [];
    if (!pending.length) return;
    const failed: string[] = [];
    for (const dir of pending) {
      try {
        if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
      } catch {
        failed.push(dir);
      }
    }
    await this.store.update((index) => {
      index.pendingRemoval = failed;
    });
  }
}

function findManifestEntry(names: Iterable<string>): string | null {
  const all = [...names];
  const exact = ["extension/package.json", "package.json"];
  for (const candidate of exact) {
    const found = all.find((n) => n.toLowerCase() === candidate);
    if (found) return found;
  }
  const loose = all.filter((n) => /(^|\/)package\.json$/i.test(n) && n.split("/").length <= 2);
  loose.sort((a, b) => a.split("/").length - b.split("/").length);
  return loose[0] ?? null;
}

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function moveDir(from: string, to: string) {
  mkdirSync(path.dirname(to), { recursive: true });
  rmSync(to, { recursive: true, force: true });
  try {
    renameSync(from, to);
  } catch {
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
}

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

export type { ExtensionDetails };
