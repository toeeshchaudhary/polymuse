/**
 * CLI entry for the Polymuse execution host (see host.ts). The desktop app embeds the
 * same host in-process instead.
 *
 *   pnpm host                       # ws://127.0.0.1:7077
 *   pnpm host:dev                   # with the DEV graft stand-in config
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { startHost } from "./host";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const list = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

const cliConfig = process.argv.includes("--graft-config") ? process.argv[process.argv.indexOf("--graft-config") + 1] : undefined;
const graftConfig =
  cliConfig || process.env.POLYMUSE_GRAFT_CONFIG
    ? path.resolve((cliConfig || process.env.POLYMUSE_GRAFT_CONFIG)!)
    : existsSync(path.join(appDir, "graft.config.json"))
      ? path.join(appDir, "graft.config.json")
      : undefined;

startHost({
  port: Number(process.env.POLYMUSE_HOST_PORT ?? 7077),
  allowedHosts: list(process.env.POLYMUSE_ALLOWED_HOSTS ?? "localhost,127.0.0.1,::1,[::1],host.docker.internal"),
  allowedOrigins: list(process.env.POLYMUSE_ALLOWED_ORIGINS ?? "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173"),
  graftConfig,
  appDir
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
