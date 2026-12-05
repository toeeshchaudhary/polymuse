import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const VERSION = "0.1.0";

function int(v: string | undefined, fallback: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export const config = {
  port: int(process.env.PORT, 8787),
  /** Where apps, releases, logs and the token live. */
  dataDir: path.resolve(process.env.DATA_DIR || "/data"),
  /** e.g. "toeesh.gay". Empty = *.localhost URLs. */
  domain: (process.env.PUBLIC_DOMAIN || "").replace(/^\.+|\.+$/g, "").toLowerCase(),
  /** http or https for public URLs (https when Cloudflare terminates TLS). */
  scheme: process.env.PUBLIC_SCHEME || "https",
  maxBytes: int(process.env.MAX_BUNDLE_BYTES, 50 * 1024 * 1024),
  version: VERSION
};

export const appsDir = () => path.join(config.dataDir, "apps");
export const tmpDir = () => path.join(config.dataDir, "tmp");
export const npmCache = () => path.join(config.dataDir, "cache", "npm");
/** gg bundled into the image lives at /opt/gg; otherwise a managed download under /data. */
export const ggDir = () =>
  process.env.POLYMUSE_GG_DIR?.trim() || (existsSync("/opt/gg") ? "/opt/gg" : path.join(config.dataDir, "gg"));

export function ensureDirs() {
  for (const d of [config.dataDir, appsDir(), tmpDir(), npmCache(), ggDir()]) mkdirSync(d, { recursive: true });
}

const TOKEN_FILE = () => path.join(config.dataDir, "token");

/** $POLYMUSE_DEPLOY_TOKEN, or a generated one persisted at <data>/token. */
export function resolveToken(): { token: string; generated: boolean } {
  const fromEnv = process.env.POLYMUSE_DEPLOY_TOKEN?.trim();
  if (fromEnv) return { token: fromEnv, generated: false };
  const file = TOKEN_FILE();
  if (existsSync(file)) {
    const saved = readFileSync(file, "utf8").trim();
    if (saved) return { token: saved, generated: false };
  }
  const token = randomBytes(32).toString("hex");
  writeFileSync(file, token + "\n", { mode: 0o600 });
  return { token, generated: true };
}

/** The URL a deployment is reachable at. */
export function publicUrl(slug: string): string {
  if (config.domain) return `${config.scheme}://${slug}.${config.domain}`;
  return `http://${slug}.localhost:${config.port}`;
}
