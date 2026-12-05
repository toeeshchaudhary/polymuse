/**
 * Muse settings. The API key is encrypted with Electron safeStorage (DPAPI on Windows,
 * Keychain on macOS, libsecret on Linux) and never leaves the main process.
 */
import { app, safeStorage } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { MuseSettings, MuseSettingsPatch } from "@polymuse/ide-protocol";

interface Stored {
  preset: string;
  baseUrl: string;
  model: string;
  autonomy: MuseSettings["autonomy"];
  maxSteps: number;
  turnTokenBudget: number;
  /** base64 of safeStorage.encryptString(key) */
  key?: string;
}

export const LIMITS = { maxSteps: [5, 1000], turnTokenBudget: [100_000, 100_000_000] } as const;
const DEFAULTS: Stored = { preset: "custom", baseUrl: "", model: "", autonomy: "auto", maxSteps: 150, turnTokenBudget: 6_000_000 };
const clamp = (n: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(n)));

function file() {
  return path.join(app.getPath("userData"), "muse.json");
}

function load(): Stored {
  try {
    return { ...DEFAULTS, ...(JSON.parse(readFileSync(file(), "utf8")) as Partial<Stored>) };
  } catch {
    return { ...DEFAULTS };
  }
}

function save(s: Stored) {
  const f = file();
  if (!existsSync(path.dirname(f))) mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(s, null, 2));
}

export async function apiKey(): Promise<string | undefined> {
  const s = load();
  if (!s.key) return undefined;
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(s.key, "base64"))).result;
  } catch {
    return undefined;
  }
}

/** Approval level, read synchronously (no key involved). */
export function autonomy(): Stored["autonomy"] {
  return load().autonomy;
}

export async function museSettings(): Promise<MuseSettings> {
  const s = load();
  const key = process.env.POLYMUSE_MUSE_KEY || (await apiKey());
  return {
    preset: s.preset,
    baseUrl: s.baseUrl,
    model: s.model,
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
  if (patch.apiKey !== undefined) {
    const k = patch.apiKey.trim();
    if (!k) delete s.key;
    else {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) {
        throw new Error("This system has no secure storage available, so Polymuse won't save the key. Set it in the POLYMUSE_MUSE_KEY environment variable instead.");
      }
      s.key = (await safeStorage.encryptStringAsync(k)).toString("base64");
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
    apiKey: process.env.POLYMUSE_MUSE_KEY || (await apiKey()),
    autonomy: s.autonomy,
    maxSteps: s.maxSteps,
    turnTokenBudget: s.turnTokenBudget
  };
}
