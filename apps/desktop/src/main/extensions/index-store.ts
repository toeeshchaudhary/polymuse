/**
 * The installed-extensions index: one JSON file under userData, replaced atomically.
 * All mutations run through a single queue so two installs can never interleave writes.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";

export interface StoredVersion {
  version: string;
  platform: string;
  dir: string;
  digest: string | null;
  installedAt: number;
}

export interface InstalledRecord {
  id: string;
  namespace: string;
  name: string;
  displayName: string;
  description: string;
  publisher: string;
  version: string;
  platform: string;
  source: "registry" | "vsix";
  digest: string | null;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
  dir: string;
  /** The directory of the version this one replaced, kept for rollback. */
  previous: StoredVersion | null;
  /** package.json as installed, used to resolve contributions without re-reading the disk. */
  manifest: Record<string, unknown>;
  origin?: string;
}

export interface ExtensionIndex {
  version: 1;
  activeTheme: string | null;
  packages: Record<string, InstalledRecord>;
  /** Directories whose removal was interrupted; retried on startup. */
  pendingRemoval?: string[];
}

const EMPTY: ExtensionIndex = { version: 1, activeTheme: null, packages: {} };

export class ExtensionIndexStore {
  private index: ExtensionIndex = structuredClone(EMPTY);
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string) {}

  load(): ExtensionIndex {
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, "utf8")) as Partial<ExtensionIndex>;
        const packages: Record<string, InstalledRecord> = {};
        for (const [id, rec] of Object.entries(raw.packages ?? {})) {
          if (rec && typeof rec.id === "string" && typeof rec.dir === "string" && rec.id === id) packages[id] = rec;
        }
        this.index = { version: 1, activeTheme: typeof raw.activeTheme === "string" ? raw.activeTheme : null, packages, pendingRemoval: Array.isArray(raw.pendingRemoval) ? raw.pendingRemoval.filter((p): p is string => typeof p === "string") : [] };
      } else {
        this.index = structuredClone(EMPTY);
      }
    } catch {
      // A corrupt index must not brick startup: extensions are reinstallable.
      this.index = structuredClone(EMPTY);
    }
    return this.snapshot();
  }

  snapshot(): ExtensionIndex {
    return structuredClone(this.index);
  }

  /** Mutate the index and write it; the callback runs inside the queue. */
  update<T>(fn: (index: ExtensionIndex) => T): Promise<T> {
    const run = async (): Promise<T> => {
      const result = fn(this.index);
      this.write();
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private write() {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.index, null, 2), "utf8");
    try {
      renameSync(tmp, this.file);
    } catch {
      rmSync(tmp, { force: true });
      writeFileSync(this.file, JSON.stringify(this.index, null, 2), "utf8");
    }
  }
}
