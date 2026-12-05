/**
 * polymuse-deploy: one container, one token, apps on subdomains.
 *
 * Startup: load state → ensure gg → restart everything that was live → listen on 8787.
 */
import { installGg, locateGg } from "@polymuse/runtime";
import http from "node:http";
import { Api } from "./api";
import { config, ensureDirs, ggDir, publicUrl, resolveToken } from "./config";
import { Router } from "./router";
import { Runner } from "./runner";
import { Store } from "./state";

function banner(token: string, generated: boolean) {
  const where = config.domain ? `${config.scheme}://*${config.domain ? `.${config.domain}` : ""}` : `http://*.localhost:${config.port}`;
  console.log("");
  console.log("  polymuse-deploy " + config.version);
  console.log("  ────────────────────────────────────────────────");
  console.log(`  server   http://localhost:${config.port}`);
  console.log(`  apps     ${where}`);
  console.log(`  data     ${config.dataDir}`);
  console.log(`  token    ${token}`);
  if (generated) console.log(`           (generated and saved to ${config.dataDir}/token)`);
  console.log("");
  console.log("  Put that URL and token in Polymuse → Settings → Deploy,");
  console.log("  or run: polymuse login --url http://localhost:" + config.port + " --token <token>");
  console.log("");
}

async function main() {
  ensureDirs();
  const { token, generated } = resolveToken();
  const store = new Store();
  store.load();

  const findGg = async () => locateGg({ managedDir: ggDir() });
  const runner = new Runner(store, findGg);
  const api = new Api(store, runner, token);
  const router = new Router(store, runner);

  const server = http.createServer((req, res) => {
    void api
      .handle(req, res)
      .then((handled) => {
        if (!handled) router.handle(req, res);
      })
      .catch((e) => {
        console.error("request failed:", e);
        if (!res.headersSent) {
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Internal error", code: "internal" }));
        }
      });
  });
  server.on("upgrade", router.upgrade);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 70_000;

  server.listen(config.port, "0.0.0.0", async () => {
    banner(token, generated);
    const gg = await findGg().catch(() => null);
    if (!gg?.path) {
      console.log("  gg       not found; downloading Graftcode Gateway…");
      try {
        await installGg(ggDir(), (m) => console.log("           " + m));
      } catch (e) {
        console.log("           install failed: " + (e instanceof Error ? e.message : String(e)));
        console.log("           module-backed apps will fail until it is available");
      }
    } else {
      console.log(`  gg       ${gg.path}`);
    }
    const restore = store.list().filter((a) => a.status === "live");
    if (restore.length) console.log(`  restarting ${restore.length} app(s)…`);
    await runner.restore(restore);
    console.log("  ready\n");
    for (const a of store.list()) if (a.status === "live") console.log(`  live  ${publicUrl(a.slug)}`);
    if (restore.length) console.log("");
  });

  const shutdown = async (signal: string) => {
    console.log(`\n${signal}: stopping apps…`);
    server.close();
    await runner.disposeAll().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((e) => {
  console.error("polymuse-deploy failed to start:", e);
  process.exit(1);
});
