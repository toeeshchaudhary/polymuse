/**
 * Muse settings. API keys are encrypted with Electron safeStorage (DPAPI on Windows,
 * Keychain on macOS, libsecret on Linux) and never leave the main process.
 *
 * Keys are stored per provider, so switching between, say, Cerebras and Baseten in
 * the provider menu does not lose the other key. An older single-key file is
 * migrated on read.
 */
import { app, safeStorage } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { museProvider, type MuseCustomProvider, type MuseSettings, type MuseSettingsPatch } from "@polymuse/ide-protocol";

interface Stored {
  preset: string;
  baseUrl: string;
  model: string;
  autonomy: MuseSettings["autonomy"];
  maxSteps: number;
  turnTokenBudget: number;
  /** Legacy single key (base64). Migrated into `keys` when read. */
  key?: string;
  /** provider id → base64 of safeStorage.encryptString(key) */
  keys?: Record<string, string>;
  customProviders?: MuseCustomProvider[];
}

export const LIMITS = { maxSteps: [5, 1000], turnTokenBudget: [100_000, 100_000_000] } as const;
const DEFAULTS: Stored = { preset: "custom", baseUrl: "", model: "", autonomy: "auto", maxSteps: 150, turnTokenBudget: 6_000_000 };
const clamp = (n: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(n)));

function file() {
  return path.join(app.getPath("userData"), "muse.json");
}

function load(): Stored {
  let parsed: Partial<Stored> = {};
  try {
    parsed = JSON.parse(readFileSync(file(), "utf8")) as Partial<Stored>;
  } catch {
    /* first run */
  }
  const s = { ...DEFAULTS, ...parsed };
  // Migrate the pre-per-provider single key.
  if (s.key) {
    s.keys = { ...(s.keys ?? {}), [s.preset || "custom"]: s.key };
    delete s.key;
  }
  s.keys ??= {};
  s.customProviders = sanitizeCustom(s.customProviders);
  return s;
}

function save(s: Stored) {
  const f = file();
  if (!existsSync(path.dirname(f))) mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(s, null, 2));
}

function sanitizeCustom(list: unknown): MuseCustomProvider[] {
  if (!Array.isArray(list)) return [];
  const out: MuseCustomProvider[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const p = item as Partial<MuseCustomProvider>;
    if (typeof p.id !== "string" || !p.id.trim()) continue;
    if (typeof p.name !== "string" || !p.name.trim()) continue;
    if (typeof p.baseUrl !== "string" || !p.baseUrl.trim()) continue;
    out.push({
      id: p.id.trim(),
      name: p.name.trim(),
      baseUrl: p.baseUrl.trim(),
      model: typeof p.model === "string" ? p.model.trim() : "",
      ...(p.keyless ? { keyless: true } : {})
    });
  }
  return out;
}

async function decrypt(value: string | undefined): Promise<string | undefined> {
  if (!value) return undefined;
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(value, "base64"))).result;
  } catch {
    return undefined;
  }
}

/** A key from the environment for a provider, if the user set one. */
function envKey(preset: string): string | undefined {
  const name = museProvider(preset)?.envVar;
  return name ? process.env[name] : undefined;
}

/** The effective key for a provider: the app-wide override, then stored, then its env var. */
export async function apiKeyFor(preset: string): Promise<string | undefined> {
  const s = load();
  return process.env.POLYMUSE_MUSE_KEY || (await decrypt(s.keys?.[preset])) || envKey(preset);
}

/** The selected provider's key. */
export async function apiKey(): Promise<string | undefined> {
  return apiKeyFor(load().preset);
}

/** Approval level, read synchronously (no key involved). */
export function autonomy(): Stored["autonomy"] {
  return load().autonomy;
}

export async function museSettings(): Promise<MuseSettings> {
  const s = load();
  const key = await apiKeyFor(s.preset);
  const savedKeys = (
    await Promise.all(Object.entries(s.keys ?? {}).map(async ([id, v]) => ((await decrypt(v)) ? id : null)))
  ).filter((id): id is string => !!id);
  return {
    preset: s.preset,
    baseUrl: s.baseUrl,
    model: s.model,
    customProviders: s.customProviders ?? [],
    savedKeys,
    autonomy: s.autonomy,
    maxSteps: s.maxSteps,
    turnTokenBudget: s.turnTokenBudget,
    hasKey: !!key,
    keyHint: key ? key.slice(-4) : undefined
  };
}

export async function saveMuseSettings(patch: MuseSettingsPatch): Promise<MuseSettings> {
  const s = load();
  if (patch.preset !== undefined) s.preset = patch.preset;
  if (patch.baseUrl !== undefined) s.baseUrl = patch.baseUrl.trim();
  if (patch.model !== undefined) s.model = patch.model.trim();
  if (patch.autonomy !== undefined) s.autonomy = patch.autonomy;
  if (patch.maxSteps !== undefined && Number.isFinite(patch.maxSteps)) s.maxSteps = clamp(patch.maxSteps, LIMITS.maxSteps);
  if (patch.turnTokenBudget !== undefined && Number.isFinite(patch.turnTokenBudget)) s.turnTokenBudget = clamp(patch.turnTokenBudget, LIMITS.turnTokenBudget);
  if (patch.customProviders !== undefined) s.customProviders = sanitizeCustom(patch.customProviders);
  if (patch.apiKey !== undefined) {
    const k = patch.apiKey.trim();
    s.keys ??= {};
    if (!k) delete s.keys[s.preset];
    else {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) {
        throw new Error("This system has no secure storage available, so Polymuse won't save the key. Set it in the provider's environment variable instead.");
      }
      s.keys[s.preset] = (await safeStorage.encryptStringAsync(k)).toString("base64");
    }
  }
  save(s);
  return museSettings();
}

/** The effective model config; the env var wins over the stored key. */
export async function modelConfig() {
  const s = load();
  return {
    baseUrl: s.baseUrl,
    model: s.model,
    apiKey: await apiKeyFor(s.preset),
    autonomy: s.autonomy,
    maxSteps: s.maxSteps,
    turnTokenBudget: s.turnTokenBudget
  };
}
