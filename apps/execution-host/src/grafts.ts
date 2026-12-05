import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PolymuseError, type WorkflowValue } from "@polymuse/core";
import type { GraftConfigFile, GraftMethodSpec, GraftServiceConfig } from "@polymuse/integrations";

// Loads generated Graft packages and calls their methods generically.
// Package names/exports come from config (copied from Graftcode Vision), never code.

interface Loaded {
  cfg: GraftServiceConfig;
  target?: Record<string, unknown>;
  error?: string;
}

export class GraftManager {
  private loaded = new Map<string, Loaded>();

  constructor(private configPath: string | undefined, private baseDir: string) {}

  get count() {
    return this.loaded.size;
  }

  async load(): Promise<void> {
    this.loaded.clear();
    if (!this.configPath || !existsSync(this.configPath)) return;
    const file = JSON.parse(readFileSync(this.configPath, "utf8")) as GraftConfigFile;
    const req = createRequire(path.join(this.baseDir, "noop.js"));
    for (const cfg of file.grafts ?? []) {
      const entry: Loaded = { cfg };
      try {
        const spec = cfg.package.startsWith(".") ? path.resolve(path.dirname(this.configPath), cfg.package) : cfg.package;
        let mod: Record<string, unknown>;
        try {
          mod = req(spec);
        } catch (e) {
          // ESM-only package: fall back to dynamic import
          const resolved = cfg.package.startsWith(".") ? pathToFileURL(spec).href : spec;
          mod = (await import(resolved)) as Record<string, unknown>;
          if (!mod) throw e;
        }
        if (cfg.graftConfig) applyGraftConfig(mod, cfg.graftConfig);
        const target = (mod[cfg.export] ?? (mod.default as Record<string, unknown> | undefined)?.[cfg.export]) as
          | Record<string, unknown>
          | undefined;
        if (!target) throw new Error(`export "${cfg.export}" not found in ${cfg.package}`);
        entry.target = target;
        if (!cfg.methods?.length) entry.cfg = { ...cfg, methods: reflectMethods(target) };
      } catch (e) {
        entry.error = e instanceof Error ? e.message : String(e);
      }
      this.loaded.set(cfg.serviceId, entry);
    }
  }

  services() {
    return [...this.loaded.values()].map((l) => ({ ...l.cfg, available: !!l.target, error: l.error }));
  }

  async invoke(serviceId: string, method: string, args: WorkflowValue[]): Promise<unknown> {
    const l = this.loaded.get(serviceId);
    if (!l) throw new PolymuseError("UNKNOWN_GRAFT", `No Graft configured for service "${serviceId}"`);
    if (!l.target) throw new PolymuseError("GRAFT_UNAVAILABLE", `Graft "${l.cfg.package}" failed to load: ${l.error}`);
    const allowed = new Set((l.cfg.methods ?? []).map((m) => m.name));
    if (!allowed.has(method)) throw new PolymuseError("METHOD_NOT_ALLOWED", `"${method}" is not an exposed method of ${l.cfg.export}`);
    const fn = l.target[method];
    if (typeof fn !== "function") throw new PolymuseError("UNKNOWN_METHOD", `${l.cfg.export}.${method} is not a function`);
    // Graftcode stateless mode: await the top-level generated call.
    return await (fn as (...a: unknown[]) => unknown).apply(l.target, args);
  }
}

/** Generated Node Grafts expose a GraftConfig with lower-case fields (host, stateless…). */
function applyGraftConfig(mod: Record<string, unknown>, overrides: Record<string, unknown>) {
  const gc = (mod.GraftConfig ?? (mod.default as Record<string, unknown> | undefined)?.GraftConfig) as
    | Record<string, unknown>
    | undefined;
  if (!gc) return;
  for (const [k, v] of Object.entries(overrides)) gc[k] = v;
}

function reflectMethods(target: Record<string, unknown>): GraftMethodSpec[] {
  return Object.getOwnPropertyNames(target)
    .filter((n) => !["length", "name", "prototype"].includes(n) && !n.startsWith("_") && typeof target[n] === "function")
    .map((name) => {
      const fn = target[name] as (...a: unknown[]) => unknown;
      return { name, params: Array.from({ length: fn.length }, (_, i) => ({ name: `arg${i}`, type: "unknown" })) };
    });
}
