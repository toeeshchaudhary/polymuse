/**
 * polymuse — run a project's workflows locally, or deploy it to a `polymuse-deploy` server.
 *
 *   polymuse serve [path]            workflow API, HTTP routes and schedules on this machine
 *   polymuse run <workflow> [path]   run one workflow once
 *   polymuse login --url http://localhost:8787 --token …
 *   polymuse deploy
 *   polymuse list | status | logs | open | stop | start | restart | rollback | remove
 */
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import {
  DeployClient,
  DeployClientError,
  effectiveConfig,
  packProject,
  resolveTargets,
  summarizeProject,
  writeConfig,
  BundleError,
  type DeployEvent,
  type DeployTarget,
  type TargetCandidate
} from "@polymuse/deploy-client";
import { run as runWorkflow, serve } from "./local";

const VERSION = "0.1.0";
const TTY = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const C = {
  dim: (s: string) => (TTY ? `\x1b[2m${s}\x1b[0m` : s),
  bold: (s: string) => (TTY ? `\x1b[1m${s}\x1b[0m` : s),
  green: (s: string) => (TTY ? `\x1b[32m${s}\x1b[0m` : s),
  red: (s: string) => (TTY ? `\x1b[31m${s}\x1b[0m` : s),
  yellow: (s: string) => (TTY ? `\x1b[33m${s}\x1b[0m` : s),
  blue: (s: string) => (TTY ? `\x1b[34m${s}\x1b[0m` : s)
};

class UsageError extends Error {}

const USAGE = `polymuse ${VERSION} — run workflows locally, or deploy to a polymuse-deploy server

  polymuse serve [path] [--port 7171]            workflow API, HTTP routes and schedules
  polymuse run <workflow> [path] [--input k=v]   run a workflow once (--json for JSON)

  polymuse login --url <url> --token <token>     save the server and token
  polymuse config                                show what is configured
  polymuse deploy [path] [options]               deploy an app or workflow
  polymuse list                                  deployments on the server
  polymuse status <slug>                         one deployment
  polymuse logs <slug> [-f]                      its log
  polymuse open <slug>                           open it in the browser
  polymuse start|stop|restart|rollback <slug>
  polymuse remove <slug> [--data]                delete it (and its data)
  polymuse doctor                                check everything

deploy options
  --target app:<name>|workflow:<name>   which app or workflow
  --name <slug>                         the subdomain (defaults to the name)
  --env KEY=VALUE                       extra environment (repeatable)
  --force                               rebuild even if the source is unchanged
  --no-wait                             return after upload
  --json                                newline-delimited JSON events

Environment: POLYMUSE_DEPLOY_URL, POLYMUSE_DEPLOY_TOKEN
Config: ~/.polymuse/deploy.json`;

interface Parsed {
  cmd: string;
  args: string[];
  flags: Record<string, string | boolean>;
}

function parse(argv: string[]): Parsed {
  const args: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      args.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else {
        const next = argv[i + 1];
        if (next && !next.startsWith("-")) {
          flags[a.slice(2)] = next;
          i++;
        } else flags[a.slice(2)] = true;
      }
    } else if (a.startsWith("-") && a.length > 1 && a !== "-") {
      for (const ch of a.slice(1)) flags[ch] = true;
    } else args.push(a);
  }
  const [cmd = "help", ...rest] = args;
  return { cmd, args: rest, flags };
}

function clientOrDie(flags: Record<string, string | boolean>): DeployClient {
  const cfg = effectiveConfig({
    url: typeof flags.url === "string" ? flags.url : undefined,
    token: typeof flags.token === "string" ? flags.token : undefined
  });
  if (!cfg.url || !cfg.token) {
    console.error(C.yellow("No deploy server configured."));
    console.error(`  Run: ${C.bold("polymuse login --url http://localhost:8787 --token <token>")}`);
    process.exit(3);
  }
  return new DeployClient({ url: cfg.url, token: cfg.token });
}

const codeFor = (e: unknown): number => {
  if (e instanceof DeployClientError) return e.code === "unauthorized" ? 4 : e.code === "unreachable" ? 3 : 1;
  if (e instanceof BundleError) return 2;
  return 1;
};

function fail(e: unknown): never {
  console.error(C.red(e instanceof Error ? e.message : String(e)));
  process.exit(codeFor(e));
}

// ── target selection ─────────────────────────────────────────────────────────

function parseTarget(spec: string): DeployTarget {
  const m = /^(app|workflow):(.+)$/.exec(spec);
  if (!m) throw new UsageError(`--target must look like app:invoice or workflow:report (got "${spec}")`);
  return { kind: m[1] as DeployTarget["kind"], name: m[2] };
}

async function chooseTarget(root: string, flags: Parsed["flags"]): Promise<DeployTarget> {
  if (typeof flags.target === "string") return parseTarget(flags.target);
  const all = resolveTargets(root);
  const apps = all.filter((t) => t.kind === "app");
  if (apps.length === 1) return { kind: "app", name: apps[0].name };
  if (!all.length) throw new UsageError("This project has no apps or workflows to deploy.");
  if (all.length === 1) return { kind: all[0].kind, name: all[0].name };
  if (typeof flags.name === "string") {
    const hit = all.find((t) => t.name === flags.name);
    if (hit) return { kind: hit.kind, name: hit.name };
  }
  if (!process.stdin.isTTY) {
    throw new UsageError(`Choose a target with --target:\n${all.map((t) => `  app:${t.name}`).join("\n")}`);
  }
  return pick(all);
}

function pick(all: TargetCandidate[]): Promise<DeployTarget> {
  console.log(C.dim("What do you want to deploy?"));
  all.forEach((t, i) => console.log(`  ${C.bold(String(i + 1))}. ${t.name}  ${C.dim(`${t.kind}${t.detail ? ` · ${t.detail}` : ""}`)}`));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`Choose [1-${all.length}]: `, (answer) => {
      rl.close();
      const n = Number(answer.trim() || "1");
      const hit = all[n - 1];
      if (!hit) throw new UsageError(`"${answer}" isn't one of the options.`);
      resolve({ kind: hit.kind, name: hit.name });
    });
  });
}

// ── rendering ───────────────────────────────────────────────────────────────

function human(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const GLYPH: Record<string, string> = { live: "✓", failed: "✕", stopped: "■" };

// ── commands ────────────────────────────────────────────────────────────────

async function login(flags: Parsed["flags"]) {
  const url = typeof flags.url === "string" ? flags.url : process.env.POLYMUSE_DEPLOY_URL;
  const token = typeof flags.token === "string" ? flags.token : process.env.POLYMUSE_DEPLOY_TOKEN;
  if (!url || !token) throw new UsageError("login needs --url and --token");
  const client = new DeployClient({ url, token });
  const info = await client.health();
  const apps = await client.apps();
  writeConfig({ url: client.url, token });
  console.log(`${C.green("✓")} Connected to ${C.bold(client.url)}  ${C.dim(`v${info.version} · ${apps.length} app${apps.length === 1 ? "" : "s"}`)}`);
  console.log(C.dim("  Saved to ~/.polymuse/deploy.json"));
}

function showConfig() {
  const cfg = effectiveConfig();
  if (!cfg.url) {
    console.log("No server configured.");
    console.log(`  ${C.dim("polymuse login --url http://localhost:8787 --token <token>")}`);
    return;
  }
  const masked = cfg.token ? `${cfg.token.slice(0, 6)}…${cfg.token.slice(-4)}` : C.red("missing");
  console.log(`server  ${cfg.url}  ${C.dim(`(${cfg.source})`)}`);
  console.log(`token   ${masked}`);
}

async function deploy(flags: Parsed["flags"], positional: string[]) {
  const root = path.resolve(positional[0] ?? process.cwd());
  if (!existsSync(path.join(root, "polymuse.json"))) throw new UsageError(`${root} has no polymuse.json`);
  const json = Boolean(flags.json);
  const target = await chooseTarget(root, flags);
  const env: Record<string, string> = {};
  const rawEnv = flags.env;
  for (const pair of Array.isArray(rawEnv) ? rawEnv : rawEnv ? [String(rawEnv)] : []) {
    const eq = pair.indexOf("=");
    if (eq < 1) throw new UsageError(`--env needs KEY=VALUE (got "${pair}")`);
    env[pair.slice(0, eq)] = pair.slice(eq + 1);
  }

  const client = clientOrDie(flags);
  const started = Date.now();
  if (!json) {
    console.log(`${C.blue("◈")} ${C.bold("polymuse")}  ${target.kind}:${target.name}  ${C.dim(`→ ${client.url}`)}`);
    console.log(`${C.green("✓")} Packed       ${C.dim("reading the project")}`);
  }
  const bundle = await packProject({ root, target, env });
  if (!json) console.log(`${C.green("✓")} Uploading    ${C.dim(human(bundle.bytes))}`);

  const { deployment, reused } = await client.deploy(bundle, {
    force: Boolean(flags.force),
    name: typeof flags.name === "string" ? flags.name : undefined,
    env
  });
  const slug = deployment.slug;

  if (json) {
    const emit = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
    emit({ type: "accepted", slug, url: deployment.url, reused });
    if (flags["no-wait"]) return emit({ type: "result", slug, url: deployment.url, status: deployment.status });
    const result = await follow(client, slug, (e) => emit({ type: "phase", ...e }), json);
    return emit({ type: "result", slug, url: result.url, status: result.status, error: result.error });
  }

  if (reused) {
    console.log(`${C.green("✓")} Live         ${C.bold(deployment.url)}`);
    console.log(C.dim("  (the same source was already deployed)"));
    return;
  }
  if (flags["no-wait"]) {
    console.log(`${C.dim("Accepted.")} It will be live at ${C.bold(deployment.url)}`);
    return;
  }

  const result = await follow(client, slug, (e) => renderPhase(e), json);
  if (result.status === "live") {
    console.log("");
    console.log(`  ${C.green("✓")} ${C.bold("Live")}  ${C.bold(result.url)}`);
    console.log(C.dim(`  took ${Math.round((Date.now() - started) / 1000)}s · release ${result.hash.slice(0, 8)} · ${slug}`));
  } else {
    console.log("");
    console.log(`  ${C.red("✕")} ${C.bold("Failed")}  ${result.error?.message ?? "unknown error"}`);
    if (result.error?.log) {
      console.log(C.dim("  ── last lines ──"));
      for (const line of result.error.log.split("\n").slice(-12)) console.log(C.dim("  " + line));
    }
    process.exit(result.error?.code && /build|tsc/.test(result.error.code) ? 5 : 6);
  }
}

function renderPhase(e: DeployEvent) {
  if (e.phase === "live" || e.phase === "failed") return;
  const glyph = e.phase === "building" ? C.yellow("◐") : C.green("✓");
  const name = e.phase.charAt(0).toUpperCase() + e.phase.slice(1);
  console.log(`${glyph} ${name.padEnd(12)} ${C.dim(e.message)}`);
}

async function follow(client: DeployClient, slug: string, cb: (e: DeployEvent) => void, json: boolean) {
  const ctl = new AbortController();
  let final: Awaited<ReturnType<DeployClient["app"]>> | null = null;
  let timer: NodeJS.Timeout | null = null;
  const deadline = setInterval(async () => {
    // The stream can stall on a dead network; poll as a backstop.
    try {
      const app = await client.app(slug);
      if (app.status === "live" || app.status === "failed" || app.status === "stopped") {
        final = app;
        ctl.abort();
      }
    } catch {
      /* keep waiting */
    }
  }, 2500);
  try {
    await client.events(
      slug,
      (e) => {
        cb(e);
        if (e.phase === "failed") {
          ctl.abort();
          return;
        }
        if (e.phase === "live" && !final) {
          // Fetch the final state so the caller has the URL and hash.
          void client.app(slug).then((a) => {
            final = a;
            ctl.abort();
          });
        }
      },
      ctl.signal
    );
  } catch (e) {
    if (!(e instanceof DOMException && e.name === "AbortError") && !ctl.signal.aborted) throw e;
  } finally {
    clearInterval(deadline);
    if (timer) clearTimeout(timer);
  }
  const app = final ?? (await client.app(slug));
  if (!json && (app.status === "failed" || app.status === "stopped") && app.error) {
    console.log(C.dim(`  ${app.error.message}`));
  }
  return app;
}

async function list(flags: Parsed["flags"]) {
  const client = clientOrDie(flags);
  const apps = await client.apps();
  if (flags.json) return process.stdout.write(JSON.stringify(apps, null, 2) + "\n");
  if (!apps.length) {
    console.log("Nothing deployed yet.");
    return;
  }
  const w = Math.min(28, Math.max(...apps.map((a) => a.slug.length)) + 2);
  for (const a of apps) {
    const dot = a.status === "live" ? C.green("●") : a.status === "failed" ? C.red("●") : a.status === "building" ? C.yellow("●") : C.dim("○");
    console.log(`${dot} ${a.slug.padEnd(w)} ${C.dim(a.target.kind.padEnd(9))} ${C.blue(a.url)}  ${C.dim(ago(a.updatedAt))}`);
  }
}

async function status(flags: Parsed["flags"], positional: string[]) {
  const slug = positional[0];
  if (!slug) throw new UsageError("status needs a slug (see `polymuse list`)");
  const client = clientOrDie(flags);
  const a = await client.app(slug);
  if (flags.json) return process.stdout.write(JSON.stringify(a, null, 2) + "\n");
  console.log(`${C.bold(a.slug)}  ${a.status === "live" ? C.green(a.status) : a.status}`);
  console.log(`  ${C.blue(a.url)}`);
  console.log(`  ${a.target.kind}:${a.target.name} · release ${a.hash.slice(0, 8)} · updated ${ago(a.updatedAt)}`);
  if (a.releases.length) console.log(`  releases ${a.releases.map((r) => r.hash.slice(0, 8)).join(", ")}`);
  if (a.error) {
    console.log(`  ${C.red(a.error.message)}`);
    if (a.error.file) console.log(`  ${C.dim(`${a.error.file}${a.error.line ? `:${a.error.line}` : ""}`)}`);
  }
}

async function logs(flags: Parsed["flags"], positional: string[]) {
  const slug = positional[0];
  if (!slug) throw new UsageError("logs needs a slug");
  const client = clientOrDie(flags);
  if (!flags.f && !flags.follow) {
    process.stdout.write(await client.logs(slug, 500));
    return;
  }
  const ctl = new AbortController();
  process.on("SIGINT", () => ctl.abort());
  await client.followLogs(slug, (line) => console.log(line), ctl.signal).catch(() => {});
}

async function action(name: string, flags: Parsed["flags"], positional: string[]) {
  const slug = positional[0];
  if (!slug) throw new UsageError(`${name} needs a slug`);
  const client = clientOrDie(flags);
  if (name === "remove") {
    await client.remove(slug, { data: Boolean(flags.data) });
    console.log(`${C.green("✓")} Removed ${slug}`);
    return;
  }
  const a = await (name === "start" ? client.start(slug) : name === "stop" ? client.stop(slug) : name === "restart" ? client.restart(slug) : client.rollback(slug));
  console.log(`${C.green("✓")} ${a.slug} ${a.status === "live" ? `live at ${C.bold(a.url)}` : a.status}`);
}

async function open(flags: Parsed["flags"], positional: string[]) {
  const slug = positional[0];
  if (!slug) throw new UsageError("open needs a slug");
  const client = clientOrDie(flags);
  const a = await client.app(slug);
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", a.url] : [a.url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).unref();
  console.log(a.url);
}

async function doctor(flags: Parsed["flags"]) {
  const ok = (s: string) => console.log(`${C.green("✓")} ${s}`);
  const bad = (s: string) => console.log(`${C.red("✕")} ${s}`);
  let problems = 0;

  const root = path.resolve(typeof flags.path === "string" ? flags.path : process.cwd());
  try {
    const p = summarizeProject(root);
    ok(`project ${p.name} · ${p.modules.length} modules · ${p.apps.length} apps · ${p.workflows.length} workflows`);
    const t = resolveTargets(root);
    if (!t.length) {
      bad("nothing to deploy");
      problems++;
    } else ok(`targets ${t.map((x) => `${x.kind}:${x.name}`).join(", ")}`);
  } catch (e) {
    bad(`project: ${e instanceof Error ? e.message : String(e)}`);
    problems++;
  }

  const cfg = effectiveConfig();
  if (!cfg.url || !cfg.token) {
    bad("no deploy server configured");
    problems++;
  } else {
    const client = new DeployClient({ url: cfg.url, token: cfg.token });
    try {
      const info = await client.health();
      ok(`server ${cfg.url}  v${info.version}  runtimes: ${info.runtimes.join(", ")}`);
      try {
        const apps = await client.apps();
        ok(`token accepted · ${apps.length} deployment${apps.length === 1 ? "" : "s"}`);
      } catch (e) {
        bad(`token: ${e instanceof Error ? e.message : String(e)}`);
        problems++;
      }
    } catch (e) {
      bad(`server: ${e instanceof Error ? e.message : String(e)}`);
      problems++;
    }
  }

  if (existsSync(path.join(root, "polymuse.json"))) {
    try {
      const size = resolveTargets(root);
      if (size.length) ok("project looks deployable");
    } catch {
      /* covered above */
    }
  }
  process.exit(problems ? 1 : 0);
}

async function main() {
  const { cmd, args, flags } = parse(process.argv.slice(2));
  if (flags.version || flags.v) return void console.log(VERSION);
  if (cmd === "help" || flags.help || flags.h) return void console.log(USAGE);
  if (cmd === "serve") return serve(flags, args);
  if (cmd === "run") return runWorkflow(flags, args, process.argv.slice(2));
  if (cmd === "login") return login(flags);
  if (cmd === "config") return showConfig();
  if (cmd === "deploy") return deploy(flags, args);
  if (cmd === "list" || cmd === "ls") return list(flags);
  if (cmd === "status") return status(flags, args);
  if (cmd === "logs") return logs(flags, args);
  if (cmd === "open") return open(flags, args);
  if (["start", "stop", "restart", "rollback", "remove", "rm"].includes(cmd)) return action(cmd === "rm" ? "remove" : cmd, flags, args);
  if (cmd === "doctor") return doctor(flags);
  throw new UsageError(`Unknown command "${cmd}". Run polymuse help.`);
}

main().catch((e) => {
  if (e instanceof UsageError) {
    console.error(C.red(e.message));
    process.exit(2);
  }
  fail(e);
});

void statSync;
