/**
 * Full-stack apps inside a project (apps/<name>/): their dev servers run as child processes
 * that Polymuse owns. Each keeps a rolling log, a status and the URL it serves on, and the
 * whole process tree is killed on stop, project close and quit.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import type { AppProcState } from "@polymuse/ide-protocol";

const MAX_LINES = 2000;
const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d{2,5})[^\s"')]*/;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

interface Proc {
  state: AppProcState;
  child: ChildProcess | null;
  lines: string[];
  partial: string;
  lastOutput?: number;
}

/**
 * A free TCP port, preferring `from` and the ports after it. Servers usually listen on "::"
 * (all interfaces, dual stack), and on Windows a 127.0.0.1 probe succeeds even when "::" is
 * taken, so probe both. `skip` holds ports already handed to apps that are still starting.
 */
export async function freePort(from = 5173, skip: Set<number> = new Set()): Promise<number> {
  const tryHost = (p: number, host?: string) =>
    new Promise<boolean>((resolve) => {
      const s = net.createServer();
      s.once("error", () => resolve(false));
      s.listen({ port: p, host, exclusive: true }, () => s.close(() => resolve(true)));
    });
  for (let p = from; p < from + 200; p++) if (!skip.has(p) && (await tryHost(p)) && (await tryHost(p, "127.0.0.1"))) return p;
  return 0;
}

/** True when something answers HTTP at the URL (any status counts: the server is up). */
export async function answers(url: string, timeoutMs = 1500): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    await fetch(url, { signal: ctl.signal, redirect: "manual" });
    clearTimeout(t);
    return true;
  } catch {
    return false;
  }
}

/** Only plain tokens reach the shell: npm args are script names, flags and package specs. */
const SAFE_ARG = /^[\w@./:^~*-]+$/;
/** Spawn npm. Windows needs a shell for npm.cmd; the command is one string of checked tokens. */
export function spawnNpm(args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; detached?: boolean }): ChildProcess {
  const bad = args.find((a) => !SAFE_ARG.test(a));
  if (bad) throw new Error(`Refusing to pass "${bad}" to npm.`);
  const common = { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ["ignore", "pipe", "pipe"] as ("ignore" | "pipe")[], windowsHide: true };
  return process.platform === "win32"
    ? // Quoted so cmd keeps ^ (its escape character) in version ranges; tokens can't contain quotes.
      spawn(["npm", ...args.map((x) => `"${x}"`)].join(" "), { ...common, shell: true })
    : spawn("npm", args, { ...common, detached: opts.detached });
}

function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  }
}

export class AppProcesses extends EventEmitter {
  private procs = new Map<string, Proc>();

  constructor(
    private root: string,
    /** Extra environment for app processes (the workflow API address and token). */
    private extraEnv: () => Record<string, string> = () => ({})
  ) {
    super();
  }

  /** Apps are the folders under apps/ that have a package.json. */
  dir(name: string) {
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) throw new Error(`"${name}" is not a valid app name (lowercase letters, digits and dashes).`);
    return path.join(this.root, "apps", name);
  }

  scripts(name: string): Record<string, string> {
    const pkg = path.join(this.dir(name), "package.json");
    if (!existsSync(pkg)) throw new Error(`apps/${name} has no package.json. Create the app first.`);
    return (JSON.parse(readFileSync(pkg, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
  }

  available(): string[] {
    const base = path.join(this.root, "apps");
    if (!existsSync(base)) return [];
    return readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(path.join(base, d.name, "package.json")))
      .map((d) => d.name)
      .sort();
  }

  list(): AppProcState[] {
    return [...this.procs.values()].map((p) => p.state);
  }

  get(name: string): AppProcState | null {
    return this.procs.get(name)?.state ?? null;
  }

  /** When the app last printed anything (a restart prints; a quiet log means it settled). */
  lastOutputAt(name: string): number {
    return this.procs.get(name)?.lastOutput ?? 0;
  }

  logs(name: string, n = 200): string[] {
    const p = this.procs.get(name);
    if (!p) return [];
    return [...p.lines, ...(p.partial ? [p.partial] : [])].slice(-n);
  }

  private set(p: Proc, patch: Partial<AppProcState>) {
    p.state = { ...p.state, ...patch };
    this.emit("state", p.state);
  }

  private push(p: Proc, chunk: string) {
    p.lastOutput = Date.now();
    const text = (p.partial + chunk.replace(ANSI, "")).replace(/\r\n?/g, "\n");
    const parts = text.split("\n");
    p.partial = parts.pop() ?? "";
    const fresh = parts.filter((l) => l.trim().length);
    if (!fresh.length) return;
    p.lines.push(...fresh);
    if (p.lines.length > MAX_LINES) p.lines.splice(0, p.lines.length - MAX_LINES);
    this.emit("log", { app: p.state.app, lines: fresh });
    if (p.state.status === "starting" && fresh.some((l) => /EADDRINUSE/.test(l))) this.set(p, { status: "crashed" });
    // The first URL the server prints is where it serves (Vite, Next, Express logs all do this).
    if (!p.state.url)
      for (const l of fresh) {
        const m = URL_RE.exec(l);
        if (m) {
          this.set(p, { url: m[0].replace("0.0.0.0", "localhost").replace(/[.,;:]+$/, "").replace(/\/$/, "") + "/" });
          break;
        }
      }
  }

  /**
   * Run `npm run <script>` in apps/<name> with PORT set to a free port. Resolves once the
   * server answers HTTP, the process exits, or `waitMs` passes.
   */
  async start(name: string, script = "dev", waitMs = 60_000, opts: { port?: number; env?: Record<string, string> } = {}): Promise<AppProcState> {
    const dir = this.dir(name);
    const scripts = this.scripts(name);
    if (!scripts[script]) throw new Error(`apps/${name}/package.json has no "${script}" script. It has: ${Object.keys(scripts).join(", ") || "none"}.`);
    if (!existsSync(path.join(dir, "node_modules"))) throw new Error(`apps/${name} has no node_modules yet. Install its packages first.`);
    this.stop(name);
    const taken = new Set([...this.procs.values()].filter((x) => x.child && x.child.exitCode === null).map((x) => x.state.port));
    const port = opts.port ?? (await freePort(5173, taken));
    const p: Proc = {
      state: { app: name, script, status: "starting", port, url: null, pid: null, exitCode: null, startedAt: Date.now() },
      child: null,
      lines: [],
      partial: ""
    };
    this.procs.set(name, p);
    const child = spawnNpm(["run", script], {
      cwd: dir,
      env: {
        ...process.env,
        ...this.extraEnv(),
        ...opts.env,
        PORT: String(port),
        BROWSER: "none",
        FORCE_COLOR: "0",
        NO_COLOR: "1",
        // node:sqlite prints an "experimental" warning on every start; it's noise in the log.
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --disable-warning=ExperimentalWarning`.trim()
      },
      detached: true
    });
    p.child = child;
    this.set(p, { pid: child.pid ?? null });
    p.lines.push(`$ npm run ${script}   (PORT=${port})`);
    child.stdout?.setEncoding("utf8").on("data", (d: string) => this.push(p, d));
    child.stderr?.setEncoding("utf8").on("data", (d: string) => this.push(p, d));
    child.on("error", (e) => {
      this.push(p, `\n${e.message}\n`);
      this.set(p, { status: "crashed", exitCode: -1 });
    });
    child.on("exit", (code) => {
      if (p.partial) this.push(p, "\n");
      if (this.procs.get(name) !== p) return;
      this.set(p, { status: p.state.status === "stopped" ? "stopped" : code === 0 ? "exited" : "crashed", exitCode: code ?? -1 });
    });

    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      if (p.state.status !== "starting") break;
      const url = p.state.url ?? `http://localhost:${port}/`;
      if (await answers(url)) {
        this.set(p, { status: "running", url });
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return p.state;
  }

  /** `npm install` in the app, its output streamed into the app's log. Resolves with the exit code. */
  install(name: string, env: Record<string, string> = {}): Promise<number> {
    const dir = this.dir(name);
    this.scripts(name);
    const p: Proc = this.procs.get(name) ?? {
      state: { app: name, script: "install", status: "exited", port: 0, url: null, pid: null, exitCode: null, startedAt: Date.now() },
      child: null,
      lines: [],
      partial: ""
    };
    this.procs.set(name, p);
    p.lines.push("$ npm install");
    this.emit("log", { app: name, lines: ["$ npm install"] });
    return new Promise((resolve) => {
      const child = spawnNpm(["install", "--no-audit", "--no-fund"], { cwd: dir, env: { ...process.env, ...env, FORCE_COLOR: "0" } });
      child.stdout?.setEncoding("utf8").on("data", (d: string) => this.push(p, d));
      child.stderr?.setEncoding("utf8").on("data", (d: string) => this.push(p, d));
      child.on("error", (e) => this.push(p, `\n${e.message}\n`));
      child.on("close", (code) => {
        if (p.partial) this.push(p, "\n");
        resolve(code ?? 1);
      });
    });
  }

  stop(name: string) {
    const p = this.procs.get(name);
    if (!p) return;
    if (p.child && p.child.exitCode === null) {
      this.set(p, { status: "stopped" });
      killTree(p.child);
    }
  }

  stopAll() {
    for (const name of this.procs.keys()) this.stop(name);
  }
}

/**
 * Run one package script to completion, streaming its output. Used for builds where nobody
 * wants a dev server: `npm run build`, a migration, a type check.
 */
export function runScript(
  cwd: string,
  script: string,
  opts: { env?: Record<string, string>; onLine?: (line: string) => void; timeoutMs?: number } = {}
): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  return new Promise((resolve) => {
    const child = spawnNpm(["run", script], { cwd, env: { ...process.env, ...opts.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
    const push = (chunk: string) => {
      for (const line of chunk.replace(ANSI, "").replace(/\r\n?/g, "\n").split("\n")) {
        if (!line.trim()) continue;
        lines.push(line);
        if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
        opts.onLine?.(line);
      }
    };
    child.stdout?.setEncoding("utf8").on("data", push);
    child.stderr?.setEncoding("utf8").on("data", push);
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          push(`\n[took longer than ${Math.round(opts.timeoutMs! / 1000)}s; stopping it]\n`);
          killTree(child);
        }, opts.timeoutMs)
      : null;
    child.on("error", (e) => push(`\n${e.message}\n`));
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, lines });
    });
  });
}
