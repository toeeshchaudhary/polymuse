/**
 * Everything that runs a project's workflows outside the canvas, wired the same way for the
 * desktop app, `polymuse serve` and the deploy server: the project system (database, secrets,
 * HTTP), the runner (API, routes, schedules, nested calls, run history), the typed clients in
 * each app, and warnings when a workflow change would break an app.
 */
import type { ExecutionEvent } from "@polymuse/core";
import { breakingForApps, writeClients } from "./clients";
import type { GatewayManager } from "./gateways";
import type { ProjectLike } from "./project-like";
import { WorkflowRunner, type RunRecord, type WorkflowContract } from "./runner";
import { ProjectSystem } from "./system";

export interface ProjectRuntimeOptions {
  project: ProjectLike;
  gateways: () => GatewayManager | null;
  /** Where the database lives (default <project>/data). */
  dataDir?: string;
  /** Environment secrets may come from after .env. */
  env?: () => Record<string, string | undefined>;
  onEvent?: (e: ExecutionEvent, workflow: string) => void;
  onRun?: (record: RunRecord) => void;
  /** Write typed clients into apps (not on a read-only deploy). Default true. */
  clients?: boolean;
  /** Fire Schedule blocks. Default true. */
  schedules?: boolean;
}

export interface ChangeReport {
  /** Things that will break an app or confuse routing. */
  warnings: string[];
  /** Generated client files rewritten. */
  clients: string[];
}

export class ProjectRuntime {
  readonly system: ProjectSystem;
  readonly runner: WorkflowRunner;
  private snapshot: WorkflowContract[] = [];

  constructor(private opts: ProjectRuntimeOptions) {
    this.system = new ProjectSystem({ root: opts.project.root, dataDir: opts.dataDir, env: opts.env });
    this.runner = new WorkflowRunner({
      project: () => opts.project,
      gateways: opts.gateways,
      system: () => this.system,
      onEvent: opts.onEvent,
      onRun: opts.onRun
    });
    this.system.setRunner((name, inputs, depth, signal) => this.runner.callForValue(name, inputs, depth, signal));
  }

  get root() {
    return this.opts.project.root;
  }

  /** Start schedules and bring generated clients up to date. */
  start(): ChangeReport {
    this.snapshot = this.runner.contracts();
    const warnings = [...this.runner.routeConflicts()];
    if (this.opts.schedules !== false) warnings.push(...this.runner.refreshSchedules());
    const clients = this.opts.clients === false ? [] : writeClients(this.root, this.snapshot);
    return { warnings, clients };
  }

  /** Call when project files change. Only workflow and app-helper changes do anything. */
  filesChanged(paths: string[]): ChangeReport {
    const rel = paths.map((p) => p.split("\\").join("/"));
    const workflows = rel.some((p) => p.startsWith("workflows/"));
    const appHelpers = rel.some((p) => /^apps\/[^/]+\/(server\/workflows\.ts|src\/api\.ts|package\.json)$/.test(p));
    if (!workflows && !appHelpers) return { warnings: [], clients: [] };
    const now = this.runner.contracts();
    const warnings = workflows ? [...breakingForApps(this.root, this.snapshot, now), ...this.runner.routeConflicts()] : [];
    this.snapshot = now;
    if (workflows && this.opts.schedules !== false) warnings.push(...this.runner.refreshSchedules());
    const clients = this.opts.clients === false ? [] : writeClients(this.root, now);
    return { warnings, clients };
  }

  close() {
    this.runner.stopSchedules();
    this.system.close();
  }
}
