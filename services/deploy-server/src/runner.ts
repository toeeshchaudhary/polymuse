/**
 * Runs a release: one Gateway per module, the workflow API, and (for app targets) the
 * app's own process. Everything is loopback inside the container; only the router is
 * reachable from outside.
 */
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import type { GgInfo, ProjectManifest } from "@polymuse/ide-protocol";
import { AppProcesses, FolderProject, GatewayManager, ProjectRuntime, WorkflowApi } from "@polymuse/runtime";
import type { BundleManifest } from "@polymuse/deploy-client";
import type { AppRecord } from "./state";
import type { Store } from "./state";
import { BuildError } from "./errors";

const PORT_FROM = 41000;

interface Live {
  record: AppRecord;
  project: FolderProject;
  gateways: GatewayManager;
  runtime: ProjectRuntime;
  workflowApi: WorkflowApi;
  apps: AppProcesses | null;
  port: number;
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

export class Runner {
  private live = new Map<string, Live>();
  private usedPorts = new Set<number>();

  constructor(
    private store: Store,
    private findGg: () => Promise<GgInfo>
  ) {}

  port(slug: string): number | undefined {
    return this.live.get(slug)?.port || undefined;
  }

  workflowApi(slug: string): WorkflowApi | undefined {
    return this.live.get(slug)?.workflowApi;
  }

  /** The deployment's workflows: routes, runs, schedules. */
  runtime(slug: string): ProjectRuntime | undefined {
    return this.live.get(slug)?.runtime;
  }

  isRunning(slug: string): boolean {
    return this.live.has(slug);
  }

  async restore(records: AppRecord[]) {
    for (const r of records) {
      if (r.status !== "live" || !this.latestDir(r)) continue;
      try {
        await this.start(r, this.latestDir(r)!);
      } catch (e) {
        this.store.log(r.slug, `could not restore: ${e instanceof Error ? e.message : String(e)}`);
        r.status = "stopped";
        r.phase = "stopped";
        this.store.upsert(r);
      }
    }
  }

  latestDir(r: AppRecord): string | null {
    const rel = r.releases.find((x) => x.hash === r.hash) ?? r.releases[0];
    return rel && existsSync(rel.dir) ? rel.dir : null;
  }

  private async allocatePort(): Promise<number> {
    for (let p = PORT_FROM; p < PORT_FROM + 2000; p++) {
      if (this.usedPorts.has(p)) continue;
      if (await portFree(p)) {
        this.usedPorts.add(p);
        return p;
      }
    }
    throw new BuildError("internal", "No free port left for this app.");
  }

  /** Bring a release up. `dir` is the release folder returned by buildRelease. */
  async start(record: AppRecord, dir: string): Promise<void> {
    await this.stop(record.slug);
    const manifestFile = path.join(dir, "polymuse.json");
    if (!existsSync(manifestFile)) throw new BuildError("bundle_invalid", "The release has no polymuse.json.");
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as ProjectManifest;
    const deployFile = path.join(dir, "deploy.json");
    const bundle: BundleManifest | null = existsSync(deployFile) ? (JSON.parse(readFileSync(deployFile, "utf8")) as BundleManifest) : null;
    const project = new FolderProject(dir, manifest);

    const gg = await this.findGg();
    if (!gg.path) throw new BuildError("runtime_missing", "Graftcode Gateway (gg) isn't installed in the container.");

    const gateways = new GatewayManager(project, () => this.findGg());
    const slug = record.slug;
    const dataDir = path.join(this.store.dataDir, "apps", slug, "data");
    // Secrets come from the deployment's own env vars only, never the server's environment.
    const deployEnv = { ...(record.env ?? {}) };
    const runtime = new ProjectRuntime({
      project,
      gateways: () => gateways,
      dataDir,
      env: () => deployEnv,
      clients: false,
      schedules: true,
      onEvent: (e, workflow) => {
        if (e.type === "log" && (e.level === "error" || e.level === "warn")) this.store.log(slug, `[${workflow}] ${e.message}`);
      },
      onRun: (r) => this.store.log(slug, `run ${r.workflow}${r.trigger ? ` (${r.trigger})` : ""}: ${r.status} in ${r.durationMs}ms`)
    });
    const workflowApi = new WorkflowApi({ runner: () => runtime.runner });

    gateways.on("log", (l: { module: string; text: string }) => this.store.log(slug, `[${l.module}] ${l.text}`));
    gateways.on("state", (s) => {
      if (s.status === "failed") this.store.log(slug, `[${s.module}] failed: ${s.error ?? ""}`);
      else this.store.log(slug, `[${s.module}] ${s.status}${s.mcpUrl ? ` ${s.mcpUrl}` : ""}`);
    });

    this.store.log(slug, `starting release ${record.hash.slice(0, 8)} from ${dir}`);
    this.store.setPhase(record, "starting", "Starting modules");
    await gateways.startAll().catch((e) => this.store.log(slug, `gateway start: ${String(e)}`));

    const apiUrl = await workflowApi.start();
    this.store.log(slug, `workflow API on ${apiUrl}`);
    const started = runtime.start();
    for (const w of started.warnings) this.store.log(slug, `warning: ${w}`);
    const routes = runtime.runner.routes();
    if (routes.length) this.store.log(slug, `routes: ${routes.map((r) => `${r.method} ${r.path} → ${r.workflow}`).join(", ")}`);
    if (runtime.runner.activeSchedules().length) this.store.log(slug, `schedules: ${runtime.runner.activeSchedules().join(", ")}`);

    let apps: AppProcesses | null = null;
    let port = 0;
    if (bundle?.app) {
      const appName = record.target.kind === "app" ? record.target.name : path.basename(bundle.app.dir);
      apps = new AppProcesses(dir, () => workflowApi.env());
      apps.on("log", ({ lines }: { lines: string[] }) => lines.forEach((l: string) => this.store.log(slug, l)));
      apps.on("state", (s) => {
        if (s.status === "crashed") this.store.log(slug, `app exited with code ${s.exitCode}`);
      });
      port = await this.allocatePort();
      this.store.setPhase(record, "starting", "Starting the app");
      const script = bundle.app.start.args.filter((a) => !a.startsWith("-"))[1] ?? "start";
      const state = await apps.start(appName, script, 90_000, {
        port,
        env: {
          ...record.env,
          DATA_DIR: dataDir,
          NODE_ENV: "production"
        }
      });
      if (state.status !== "running") {
        const logs = apps.logs(appName, 40).join("\n");
        throw new BuildError(state.status === "starting" ? "health_timeout" : "app_start_failed",
          state.status === "starting" ? "The app didn't answer within 90 seconds." : "The app started and stopped.",
          { log: logs }
        );
      }
      this.store.log(slug, `app listening on 127.0.0.1:${port}`);
      record.port = port;
      record.pid = state.pid ?? undefined;
    } else {
      record.port = 0;
    }

    this.live.set(slug, { record, project, gateways, runtime, workflowApi, apps, port });
    this.store.setPhase(record, "verifying", "Checking it answers");
  }

  async stop(slug: string, opts: { keepStatus?: boolean } = {}) {
    const l = this.live.get(slug);
    if (!l) return;
    this.live.delete(slug);
    if (l.apps) l.apps.stopAll();
    l.workflowApi.close();
    l.runtime.close();
    await l.gateways.disposeAll().catch(() => {});
    if (l.port) this.usedPorts.delete(l.port);
    if (!opts.keepStatus) {
      const r = this.store.get(slug);
      if (r && r.status !== "failed") {
        r.status = "stopped";
        r.phase = "stopped";
        r.updatedAt = new Date().toISOString();
        this.store.upsert(r);
        this.store.event(slug, "stopped", "Stopped");
      }
    }
  }

  async restart(record: AppRecord, dir: string) {
    await this.start(record, dir);
  }

  async disposeAll() {
    await Promise.all([...this.live.keys()].map((slug) => this.stop(slug)));
  }
}
