/** `~/.polymuse/deploy.json`: where the CLI remembers the server. */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface DeployConfig {
  url: string;
  token: string;
}

export function configPath(): string {
  return process.env.POLYMUSE_DEPLOY_CONFIG || path.join(os.homedir(), ".polymuse", "deploy.json");
}

export function readConfig(file = configPath()): Partial<DeployConfig> {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Partial<DeployConfig>;
  } catch {
    return {};
  }
}

export function writeConfig(cfg: DeployConfig, file = configPath()): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    /* Windows */
  }
}

/** Flags/env win over the file. Returns nulls when nothing is configured. */
export function effectiveConfig(flags: { url?: string; token?: string } = {}): { url: string | null; token: string | null; source: string } {
  const file = readConfig();
  const url = flags.url || process.env.POLYMUSE_DEPLOY_URL || file.url || null;
  const token = flags.token || process.env.POLYMUSE_DEPLOY_TOKEN || file.token || null;
  const source = flags.url || flags.token ? "flags" : process.env.POLYMUSE_DEPLOY_URL || process.env.POLYMUSE_DEPLOY_TOKEN ? "environment" : url && token ? "config file" : "none";
  return { url: url ? url.replace(/\/+$/, "") : null, token: token ?? null, source };
}

export function clearConfig(file = configPath()): void {
  if (existsSync(file)) writeFileSync(file, "{}\n", { mode: 0o600 });
}
