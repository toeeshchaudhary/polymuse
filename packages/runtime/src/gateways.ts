/**
 * One Graftcode Gateway (`gg`) process per project module.
 *
 * start: build (if the language needs it) → spawn gg with cwd in .polymuse/run/<module>
 * → poll MCP `initialize` until it answers → "running" (generation++ so the renderer
 * re-discovers). Saving a file inside a module restarts its Gateway after a short debounce.
 */
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import net from "node:net";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { GatewayLogLine, GatewayState, ModuleManifest } from "@polymuse/ide-protocol";
import { LANGUAGES, refreshPath } from "./languages";
import type { GgInfo } from "@polymuse/ide-protocol";
import type { ProjectLike } from "./project-like";

/** How to find `gg`. The desktop reads settings; the deploy server looks on PATH. */
export type GgLocator = () => Promise<GgInfo>;

const READY_TIMEOUT_MS = 240_000;
const LOG_LIMIT = 3000;
const RESTART_DEBOUNCE_MS = 900;
// gg's module analyser prints one line per file of its own bundled libraries on first
// run; none of it concerns the user's code.
const NOISE = /when loading .*[\\/]\.graftcode[\\/]|^\s*warnings\.warn\(|Runtime dependency of PyGObject|python3-gi|pygobject\.readthedocs|^Depends on your Linux distro|^If necessary, please refer/;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

interface Gateway {
  state: GatewayState;
  child?: ChildProcess;
  logs: GatewayLogLine[];
  stopping?: boolean;
  restartTimer?: NodeJS.Timeout;
  /** Bumps on every start; stale async steps check it and bail. */
  attempt: number;
}

function portFreeOn(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", (e: NodeJS.ErrnoException) => resolve(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT"));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

/** A port is free only if nothing holds it on loopback or on every interface (Windows lets these overlap). */
async function portFree(port: number): Promise<boolean> {
  for (const host of ["127.0.0.1", "0.0.0.0", "::1"]) if (!(await portFreeOn(port, host))) return false;
  return true;
}

export class GatewayManager extends EventEmitter {
  private gateways = new Map<string, Gateway>();
  private usedPorts = new Set<number>();

  constructor(
    private project: ProjectLike,
    private findGg: GgLocator
  ) {
    super();
    project.on("change", (paths: string[]) => this.onFilesChanged(paths));
    project.on("manifest", () => this.syncModules());
    this.syncModules();
  }

  list(): GatewayState[] {
    return this.project.manifest.modules.map((m) => this.ensure(m).state);
  }

  logs(name: string): GatewayLogLine[] {
    return this.gateways.get(name)?.logs ?? [];
  }

  async startAll() {
    await Promise.all(this.project.manifest.modules.map((m) => this.start(m.name)));
  }

  async start(name: string): Promise<void> {
    const m = this.project.module(name);
    if (!m) throw new Error(`No module called ${name}`);
    const gw = this.ensure(m);
    if (gw.child && !gw.stopping) return;
    const attempt = ++gw.attempt;
    const lang = LANGUAGES[m.language];
    const dir = this.project.moduleDir(m);

    const gg = await this.findGg();
    if (!gg.path) {
      return this.fail(gw, "Graftcode Gateway (gg) is not installed. Install it from the Services panel, or set its path.");
    }

    await refreshPath();
    await this.allocatePorts(gw);
    const envCtx = { envDir: this.project.resolve(path.join(".polymuse", "venvs", m.name)) };
    if (lang.build) {
      this.set(gw, { status: "building", error: undefined });
      try {
        await lang.build(dir, (line) => this.log(gw, "system", line), envCtx);
      } catch (e) {
        if (attempt !== gw.attempt) return;
        const msg = e instanceof Error ? e.message : String(e);
        for (const line of msg.split(/\r?\n/)) this.log(gw, "stderr", line);
        // The first line is often just "Determining projects to restore…": surface the real error line.
        const lines = msg.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const reason = lines.find((l) => /\berror\b/i.test(l)) ?? lines[lines.length - 1] ?? "unknown error";
        return this.fail(gw, `Build failed: ${reason}`);
      }
      if (attempt !== gw.attempt) return;
    }

    const args = [
      "--runtime",
      lang.runtime,
      "--modules",
      lang.target(dir, m),
      "--port",
      String(gw.state.ports.ws),
      "--httpPort",
      String(gw.state.ports.http),
      // Keep the Unified Graft Model local; nothing is uploaded unless the user opts in.
      "--GSMU=0"
    ];
    this.set(gw, { status: gw.state.status === "restarting" ? "restarting" : "starting", error: undefined });
    this.log(gw, "system", `$ gg ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}`);
    // Gateway copies the module into a temp folder on every start and never removes it. Give it
    // one of its own, emptied here, so those copies don't pile up in the system temp directory.
    const tmp = path.join(this.project.runDir(m.name), "tmp");
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const child = spawn(gg.path, args, {
      cwd: this.project.runDir(m.name),
      windowsHide: true,
      detached: process.platform !== "win32",
      env: { ...process.env, ...(lang.env ? await lang.env(dir, envCtx) : {}), TMPDIR: tmp, TEMP: tmp, TMP: tmp, NO_COLOR: "1" }
    });
    gw.child = child;
    gw.stopping = false;
    this.set(gw, { pid: child.pid });

    const pipe = (stream: "stdout" | "stderr") => {
      let buf = "";
      child[stream]?.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? "";
        for (const l of lines) this.log(gw, stream, l);
      });
    };
    pipe("stdout");
    pipe("stderr");

    child.on("exit", (code) => {
      if (gw.child !== child) return;
      gw.child = undefined;
      if (gw.stopping) {
        this.set(gw, { status: "stopped", pid: undefined });
        return;
      }
      const reason = gw.logs
        .filter((l) => /\[Error\]|Error:|Exception/.test(l.text))
        .slice(-3)
        .map((l) => l.text.replace(/^\[[^\]]+\]\s*\[Error\]\s*/, ""))
        .join(" · ");
      this.fail(gw, `Gateway exited (code ${code ?? "?"})${reason ? `: ${reason}` : ". See the Output panel."}`);
    });
    child.on("error", (e) => this.fail(gw, `Could not start gg: ${e.message}`));

    // Readiness: MCP initialize answers.
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (attempt !== gw.attempt || gw.child !== child) return;
      if (await this.ready(gw.state.mcpUrl)) {
        this.set(gw, { status: "running", generation: gw.state.generation + 1 });
        this.log(gw, "system", `ready: ${gw.state.mcpUrl}`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (attempt === gw.attempt) {
      await this.stop(name);
      this.fail(gw, `Gateway did not answer on ${gw.state.mcpUrl} within ${READY_TIMEOUT_MS / 1000}s`);
    }
  }

  async stop(name: string): Promise<void> {
    const gw = this.gateways.get(name);
    if (!gw) return;
    gw.attempt++;
    clearTimeout(gw.restartTimer);
    const child = gw.child;
    if (!child?.pid) {
      this.set(gw, { status: "stopped", pid: undefined });
      return;
    }
    gw.stopping = true;
    await killTree(child.pid);
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null) return resolve();
      const t = setTimeout(resolve, 5000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
    gw.child = undefined;
    this.set(gw, { status: "stopped", pid: undefined });
  }

  async restart(name: string): Promise<void> {
    const gw = this.gateways.get(name);
    if (gw) this.set(gw, { status: "restarting" });
    await this.stop(name);
    if (gw) this.set(gw, { status: "restarting" });
    await this.start(name);
  }

  async disposeAll() {
    await Promise.all([...this.gateways.keys()].map((n) => this.stop(n)));
  }

  private ensure(m: ModuleManifest): Gateway {
    let gw = this.gateways.get(m.name);
    if (!gw) {
      gw = {
        logs: [],
        attempt: 0,
        state: {
          module: m.name,
          language: m.language,
          status: "stopped",
          mcpUrl: "",
          ports: { ws: 0, http: 0 },
          since: Date.now(),
          generation: 0
        }
      };
      this.gateways.set(m.name, gw);
    }
    gw.state.language = m.language;
    return gw;
  }

  private syncModules() {
    const names = new Set(this.project.manifest.modules.map((m) => m.name));
    for (const name of [...this.gateways.keys()]) {
      if (!names.has(name)) {
        void this.stop(name).then(() => {
          const gw = this.gateways.get(name);
          if (gw) for (const p of [gw.state.ports.ws, gw.state.ports.http]) this.usedPorts.delete(p);
          this.gateways.delete(name);
        });
      }
    }
    for (const m of this.project.manifest.modules) this.ensure(m);
  }

  private async allocatePorts(gw: Gateway) {
    if (gw.state.ports.http && (await portFree(gw.state.ports.http)) && (await portFree(gw.state.ports.ws))) return;
    const pick = async (from: number) => {
      for (let p = from; p < from + 400; p++) {
        if (this.usedPorts.has(p)) continue;
        if (await portFree(p)) {
          this.usedPorts.add(p);
          return p;
        }
      }
      throw new Error("No free port found for the Gateway");
    };
    const http = await pick(8101);
    const ws = await pick(8001);
    this.set(gw, { ports: { ws, http }, mcpUrl: `http://127.0.0.1:${http}/mcp` });
  }

  private async ready(url: string): Promise<boolean> {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "polymuse-readiness", version: "0" } }
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (!res.ok) return false;
      const text = await res.text();
      return text.includes('"result"');
    } catch {
      return false;
    }
  }

  private onFilesChanged(paths: string[]) {
    const touched = new Set<string>();
    for (const p of paths) {
      const m = this.project.moduleFor(p);
      if (!m) continue;
      const inner = p.slice(m.dir.length + 1);
      if (LANGUAGES[m.language].ignore.test(inner)) continue;
      touched.add(m.name);
    }
    for (const name of touched) {
      const gw = this.gateways.get(name);
      if (!gw || gw.state.status === "stopped") continue;
      clearTimeout(gw.restartTimer);
      gw.restartTimer = setTimeout(() => {
        this.log(gw, "system", "source changed: restarting Gateway");
        void this.restart(name);
      }, RESTART_DEBOUNCE_MS);
    }
  }

  private fail(gw: Gateway, error: string) {
    this.log(gw, "system", error);
    this.set(gw, { status: "failed", error, pid: undefined });
  }

  private set(gw: Gateway, patch: Partial<GatewayState>) {
    const statusChanged = patch.status && patch.status !== gw.state.status;
    gw.state = { ...gw.state, ...patch, since: statusChanged ? Date.now() : gw.state.since };
    this.emit("state", gw.state);
  }

  private log(gw: Gateway, stream: GatewayLogLine["stream"], raw: string) {
    const text = raw.replace(ANSI, "").replace(/\s+$/, "");
    if (!text || NOISE.test(text)) return;
    const line: GatewayLogLine = { module: gw.state.module, stream, text, at: Date.now() };
    gw.logs.push(line);
    if (gw.logs.length > LOG_LIMIT) gw.logs.splice(0, gw.logs.length - LOG_LIMIT);
    this.emit("log", line);
  }
}

function killTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve());
    } else {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        try {
          process.kill(pid, "SIGTERM");
        } catch {
          /* already gone */
        }
      }
      resolve();
    }
  });
}
