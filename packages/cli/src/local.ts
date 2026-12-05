/**
 * Running a project's workflows on this machine, without the desktop app:
 *
 *   polymuse serve [path] [--port 7171]    the workflow API, HTTP routes and schedules
 *   polymuse run <workflow> [path] [--input key=value ...] [--json]
 *
 * `serve` writes .polymuse/serve.json so the project's apps (`npm run dev` in apps/<name>)
 * find the API and forward their /api routes to it.
 */
import { watch, type FSWatcher } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FolderProject,
  GatewayManager,
  ProjectRuntime,
  WorkflowApi,
  clearServeInfo,
  locateGg,
  writeServeInfo,
  type RunRecord
} from "@polymuse/runtime";

type Flags = Record<string, string | boolean>;
const TTY = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const dim = (s: string) => (TTY ? `\x1b[2m${s}\x1b[0m` : s);
const bold = (s: string) => (TTY ? `\x1b[1m${s}\x1b[0m` : s);
const green = (s: string) => (TTY ? `\x1b[32m${s}\x1b[0m` : s);
const red = (s: string) => (TTY ? `\x1b[31m${s}\x1b[0m` : s);
const yellow = (s: string) => (TTY ? `\x1b[33m${s}\x1b[0m` : s);

const findGg = () => locateGg({ managedDir: path.join(os.homedir(), ".polymuse", "gg"), homeTools: true });

function open(root: string | undefined) {
  const project = FolderProject.open(root ?? process.cwd());
  const gateways = new GatewayManager(project, findGg);
  return { project, gateways };
}

function runLine(r: RunRecord): string {
  const ok = r.status === "success";
  const what = `${r.workflow}${r.trigger ? ` ${dim(`(${r.trigger})`)}` : ""}`;
  const err = r.errors[0] ? ` ${red(r.errors[0].message)}` : "";
  return `${new Date(r.at).toLocaleTimeString()} ${ok ? green("✓") : red("✗")} ${what} ${dim(`${r.status} · ${r.durationMs}ms`)}${err}`;
}

/** Bring up only the modules the project has; built-in-only projects need no gg at all. */
async function startModules(project: FolderProject, gateways: GatewayManager, log: (s: string) => void) {
  if (!project.manifest.modules.length) return;
  const gg = await findGg();
  if (!gg.path) {
    log(yellow(`Graftcode Gateway (gg) isn't installed, so module functions won't run. Set POLYMUSE_GG or put gg on PATH. Built-in blocks still work.`));
    return;
  }
  gateways.on("state", (s: { module: string; status: string; error?: string }) => {
    if (s.status === "running") log(dim(`module ${s.module} running`));
    if (s.status === "failed") log(red(`module ${s.module} failed: ${s.error ?? ""}`));
  });
  await gateways.startAll().catch((e) => log(red(`modules: ${e instanceof Error ? e.message : e}`)));
}

export async function serve(flags: Flags, positional: string[]) {
  const { project, gateways } = open(positional[0]);
  const root = project.root;
  const port = flags.port ? Number(flags.port) : 7171;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port ${flags.port} is not a port number.`);

  const runtime = new ProjectRuntime({
    project,
    gateways: () => gateways,
    env: () => process.env,
    onRun: (r) => console.log(runLine(r))
  });
  const api = new WorkflowApi({ runner: () => runtime.runner, port, token: process.env.POLYMUSE_TOKEN });
  let url: string;
  try {
    url = await api.start();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EADDRINUSE") throw new Error(`Port ${port} is in use. Pick another with --port.`);
    throw e;
  }
  writeServeInfo(root, { url, token: api.token, by: "polymuse serve" });

  console.log(`${bold("polymuse serve")} ${dim(root)}`);
  await startModules(project, gateways, (s) => console.log(s));
  const started = runtime.start();

  console.log(`\n  API      ${url}`);
  console.log(`  token    ${api.token}  ${dim("(also in .polymuse/serve.json)")}`);
  const routes = runtime.runner.routes();
  console.log(`  routes   ${routes.length ? "" : dim("none")}`);
  for (const r of routes) console.log(`    ${r.method.padEnd(6)} ${r.path}  ${dim(`→ ${r.workflow}`)}`);
  const schedules = runtime.runner.activeSchedules();
  if (schedules.length) {
    console.log("  schedules");
    for (const s of schedules) {
      const [wf, , every] = s.split(":");
      console.log(`    every ${every}  ${dim(`→ ${wf}`)}`);
    }
  }
  console.log(dim(`\n  Apps: run \`npm run dev\` in apps/<name>; their /api routes reach these workflows. Ctrl+C stops.\n`));
  for (const w of [...started.warnings]) console.log(yellow(`warning: ${w}`));
  for (const c of started.clients) console.log(dim(`updated ${c}`));

  // Watch workflows/ and apps/ so new routes, schedules and typed clients follow edits.
  const watchers: FSWatcher[] = [];
  let pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    const paths = [...pending];
    pending = new Set();
    const report = runtime.filesChanged(paths);
    for (const w of report.warnings) console.log(yellow(`warning: ${w}`));
    for (const c of report.clients) console.log(dim(`updated ${c}`));
    if (paths.some((p) => p.startsWith("workflows/"))) {
      const now = runtime.runner.routes();
      console.log(dim(`workflows changed · ${now.length} route${now.length === 1 ? "" : "s"}, ${runtime.runner.activeSchedules().length} schedule(s)`));
    }
  };
  for (const dir of ["workflows", "apps"]) {
    try {
      watchers.push(
        watch(path.join(root, dir), { recursive: true }, (_e, file) => {
          if (!file) return;
          const rel = `${dir}/${String(file).split(path.sep).join("/")}`;
          if (rel.includes("/node_modules/") || rel.endsWith(".gen.ts")) return;
          pending.add(rel);
          clearTimeout(timer);
          timer = setTimeout(flush, 300);
        })
      );
    } catch {
      /* the folder doesn't exist yet */
    }
  }

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    console.log(dim("\nstopping…"));
    watchers.forEach((w) => w.close());
    clearServeInfo(root);
    api.close();
    runtime.close();
    await gateways.disposeAll().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
}

/** "3" → 3, "[1,2]" → [1, 2], "hello" → "hello". */
function value(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** --input/-i are repeatable, so read them from argv rather than the last-wins flag map. */
export function inputsFromArgv(argv: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    let spec: string | undefined;
    if (a === "--input" || a === "-i") spec = argv[++i];
    else if (a.startsWith("--input=")) spec = a.slice("--input=".length);
    if (spec === undefined) continue;
    const eq = spec.indexOf("=");
    if (eq < 1) throw new Error(`--input ${spec}: use name=value.`);
    out[spec.slice(0, eq)] = value(spec.slice(eq + 1));
  }
  return out;
}

export async function run(flags: Flags, positional: string[], argv: string[]) {
  // `-i name=value` leaves the value among the positional args; drop those.
  const consumed = new Set(argv.filter((_a, i) => argv[i - 1] === "-i"));
  const [name, where] = positional.filter((a) => !consumed.has(a));
  if (!name) throw new Error("Which workflow? polymuse run <workflow> [path] [--input name=value]");
  const { project, gateways } = open(where);
  const runtime = new ProjectRuntime({ project, gateways: () => gateways, env: () => process.env, clients: false, schedules: false });
  try {
    const doc = runtime.runner.load(name);
    if (doc.services.some((s) => s.id.startsWith("mod:") && doc.nodes.some((n) => n.functionId.startsWith(`${s.id}::`)))) await startModules(project, gateways, (s) => console.error(s));
    const r = await runtime.runner.run(name, inputsFromArgv(argv), { source: "cli" });
    if (flags.json) console.log(JSON.stringify({ ok: r.ok, status: r.status, durationMs: r.durationMs, outputs: r.outputs, response: r.response, errors: r.errors }, null, 2));
    else {
      console.log(`${r.ok ? green("✓") : red("✗")} ${name} ${dim(`${r.status} · ${r.durationMs}ms`)}`);
      for (const [k, v] of Object.entries(r.outputs)) console.log(`${bold(k)}: ${typeof v === "string" ? v : JSON.stringify(v, null, 2)}`);
      if (r.response) console.log(`${bold("response")} ${r.response.status}: ${JSON.stringify(r.response.body, null, 2)}`);
      for (const e of r.errors) console.error(red(`${e.node}: ${e.message}`));
    }
    process.exitCode = r.ok ? 0 : 1;
  } finally {
    runtime.close();
    await gateways.disposeAll().catch(() => {});
  }
}
