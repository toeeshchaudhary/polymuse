/**
 * Muse's full-stack app tools: scaffold apps/<name>/, install packages, run its dev server,
 * read its logs, call its API and load its pages to prove they render.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { answers, spawnNpm, type AppProcesses } from "@polymuse/runtime";
import type { PageReport } from "../page-check";
import type { WorkflowContract } from "@polymuse/runtime";
import type { ToolSpec } from "./model";
import { appTemplate } from "./app-template";

type Args = Record<string, unknown>;
interface Outcome {
  ok: boolean;
  content: string;
  title: string;
  detail?: string;
}
/** The subset of the tool context these tools need. */
export interface AppToolContext {
  project(): { root: string; resolve(rel: string): string } | null;
  apps(): AppProcesses | null;
  checkPage(url: string, opts?: { script?: string }): Promise<PageReport>;
  workflowContracts(): WorkflowContract[];
  deployReady(): { configured: boolean; url: string };
  deploy(req: { target: { kind: "app" | "workflow"; name: string }; name?: string; env?: Record<string, string>; force?: boolean }): Promise<{ slug: string; url: string; status: string; error?: { message: string } }>;
  autonomy(): "ask" | "auto";
  approve(message: string): Promise<boolean>;
  snapshot: { record(abs: string): void };
  signal: AbortSignal;
  open(target: { kind: "preview"; path: string; url?: string }): void;
}

const str = (description: string) => ({ type: "string", description });
const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolSpec => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } }
});
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n…(${s.length - n} more characters)` : s);
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "app";

function needApps(ctx: AppToolContext) {
  const a = ctx.apps();
  if (!a || !ctx.project()) throw new Error("No project is open. Call create_project first.");
  return a;
}

/**
 * The URL of a path on a running app, once the server answers. A file change makes the dev
 * server restart (tsx watch), so wait out the gap instead of failing the call.
 */
async function appUrl(ctx: AppToolContext, app: string, p = "/") {
  const st = needApps(ctx).get(app);
  if (!st || (st.status !== "running" && st.status !== "starting") || !st.url) throw new Error(`${app} is not running. Call start_app first.`);
  const apps = needApps(ctx);
  // A file write just before this call may not have triggered the restart yet: give the
  // watcher a moment, then wait for the server to answer with a quiet log.
  await new Promise((r) => setTimeout(r, 500));
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && !ctx.signal.aborted && (!(await answers(st.url)) || Date.now() - apps.lastOutputAt(app) < 700)) {
    const now = needApps(ctx).get(app);
    if (now?.status === "crashed" || now?.status === "exited") throw new Error(`${app} stopped (${now.status}). Read app_logs, fix the error, then start_app.`);
    await new Promise((r) => setTimeout(r, 400));
  }
  return new URL(p.replace(/^\/?/, "/"), st.url).toString();
}

/** npm with a long timeout; output is kept for the model. */
function npm(args: string[], cwd: string, signal: AbortSignal, timeoutMs = 600_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawnNpm(args, { cwd, env: { ...process.env, FORCE_COLOR: "0" } });
    let out = "";
    child.stdout?.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.stderr?.setEncoding("utf8").on("data", (d: string) => (out += d));
    const t = setTimeout(() => child.kill(), timeoutMs);
    const abort = () => child.kill();
    signal.addEventListener("abort", abort, { once: true });
    child.on("error", (e) => (out += `\n${e.message}`));
    child.on("close", (code) => {
      clearTimeout(t);
      signal.removeEventListener("abort", abort);
      resolve({ code: code ?? 1, out });
    });
  });
}

const tail = (lines: string[], n: number) => lines.slice(-n).join("\n");

const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
/** runWorkflow("name", …) on the server or the page, or a direct /api/workflows/<name> call. */
const WORKFLOW_CALL = [/\brunWorkflow\s*(?:<[^>()]*>)?\(\s*["'`]([\w.-]+)["'`]/g, /\/api\/workflows\/([\w.-]+)/g];

/** The workflow names an app's code calls. server/workflows.ts is the helper itself, so it is skipped. */
export function workflowsUsedBy(appDir: string): Set<string> {
  const used = new Set<string>();
  const visit = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const abs = path.join(dir, entry);
      if (statSync(abs).isDirectory()) visit(abs);
      else if (CODE_FILE.test(entry) && path.relative(appDir, abs).split(path.sep).join("/") !== "server/workflows.ts") {
        // Commented-out calls and examples don't count. Only whole-line // comments are cut, so URLs stay intact.
        const text = readFileSync(abs, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/^\s*\/\/.*$/gm, "");
        for (const re of WORKFLOW_CALL) for (const m of text.matchAll(re)) used.add(m[1]);
      }
    }
  };
  visit(path.join(appDir, "server"));
  visit(path.join(appDir, "src"));
  return used;
}

/**
 * Polymuse apps run on workflows: refuse to present or ship one whose logic never touches a
 * workflow, or that calls a workflow the project doesn't have. Returns the problem, or the
 * workflows the app runs.
 */
function workflowGate(ctx: AppToolContext, app: string): { problem: string } | { used: string[] } {
  const apps = needApps(ctx);
  const used = workflowsUsedBy(apps.dir(app));
  const known = new Set(ctx.workflowContracts().map((c) => c.name));
  if (!used.size)
    return {
      problem: `apps/${app} doesn't run any workflow. In Polymuse the app's logic lives in functions wired into workflows; the app only stores data and calls them. Move the logic out of the routes and components: build it as module functions, save_workflow, prove it with run_workflow, then call it from the routes with runWorkflow("<name>", inputs) (workflow_endpoints lists the ids). ${known.size ? `Existing workflows: ${[...known].join(", ")}.` : "The project has no workflows yet."}`
    };
  const missing = [...used].filter((n) => !known.has(n));
  if (missing.length)
    return {
      problem: `apps/${app} calls workflow${missing.length === 1 ? "" : "s"} that don't exist: ${missing.join(", ")}. ${known.size ? `The project has: ${[...known].join(", ")}.` : "The project has no workflows yet."} Build the missing ones with save_workflow (and prove them with run_workflow), or fix the names in the code.`
    };
  return { used: [...used].sort() };
}

export const APP_TOOLS: { spec: ToolSpec; run(a: Args, ctx: AppToolContext): Promise<Outcome> }[] = [
  {
    spec: fn(
      "create_app",
      "Start a full-stack web app in apps/<name>/: React + TypeScript front end (src/), Express API (server/api.ts, under /api), SQLite database (server/db.ts, node:sqlite), one dev server on one port with hot reload. It comes with a small working example (a list of items) to replace. Then call install_packages and start_app.",
      { name: str("Short app name, e.g. habit-tracker"), title: str("Human title shown on the page, e.g. Habit tracker") },
      ["name"]
    ),
    async run(a, ctx) {
      const p = ctx.project();
      if (!p) throw new Error("No project is open. Call create_project first.");
      const name = slug(String(a.name));
      const title = String(a.title ?? a.name);
      const dir = p.resolve(`apps/${name}`);
      if (existsSync(dir) && readdirSync(dir).length) throw new Error(`apps/${name} already exists. Edit it, or pick another name.`);
      if (ctx.autonomy() === "ask" && !(await ctx.approve(`Create a full-stack app in apps/${name}?`))) throw new Error("The user declined.");
      const files = appTemplate(name, title);
      for (const [rel, content] of Object.entries(files)) {
        const abs = path.join(dir, rel);
        ctx.snapshot.record(abs);
        mkdirSync(path.dirname(abs), { recursive: true });
        writeFileSync(abs, content);
      }
      return {
        ok: true,
        title: `Created app ${name} (React + Express + SQLite)`,
        content: `Created apps/${name}/ with:\n${Object.keys(files)
          .map((f) => `- apps/${name}/${f}`)
          .join("\n")}\nNext: install_packages {"app":"${name}"}, then start_app. Replace the example items API and page with what the user asked for.\n${
          ctx.workflowContracts().length
            ? `The project's workflows (${ctx.workflowContracts().map((c) => c.name).join(", ")}) are this app's back end: call them from the routes with runWorkflow; workflow_endpoints lists their ids.`
            : "The project has no workflows yet. The app's logic belongs in workflows, not in server/ or src/: build the module functions and save_workflow for each thing the app does, prove them with run_workflow, then call them from the routes with runWorkflow. open_preview refuses an app that runs no workflows."
        }`
      };
    }
  },
  {
    spec: fn(
      "install_packages",
      "Install an app's npm packages (no packages = everything in package.json). Pass packages to add new ones, e.g. [\"zod\"] or [\"recharts\"]. Adding packages asks the user first.",
      {
        app: str("App name (folder under apps/)"),
        packages: { type: "array", items: { type: "string" }, description: "Packages to add, e.g. [\"zod@^3\"]. Omit to install what package.json lists." },
        dev: { type: "boolean", description: "Add as devDependencies" }
      },
      ["app"]
    ),
    async run(a, ctx) {
      const apps = needApps(ctx);
      const name = String(a.app);
      const dir = apps.dir(name);
      apps.scripts(name); // throws if there is no package.json
      const pkgs = (Array.isArray(a.packages) ? a.packages : []).map(String).filter((x) => /^(@[\w.-]+\/)?[\w.-]+(@[\w.^~*-]+)?$/.test(x));
      if (Array.isArray(a.packages) && pkgs.length !== a.packages.length) throw new Error("A package name is not valid. Use plain npm names, e.g. zod or @scope/pkg@^1.");
      if ((pkgs.length || ctx.autonomy() === "ask") && !(await ctx.approve(`Install npm packages in apps/${name}?\n${pkgs.length ? pkgs.join(" ") : "(everything in package.json)"}`)))
        throw new Error("The user declined the install.");
      const restart = apps.get(name)?.status === "running";
      const r = await npm(["install", "--no-audit", "--no-fund", ...(a.dev ? ["--save-dev"] : []), ...pkgs], dir, ctx.signal);
      const out = r.out.trim().split("\n").slice(-25).join("\n");
      return {
        ok: r.code === 0,
        title: `npm install${pkgs.length ? ` ${pkgs.join(" ")}` : ""} in ${name} → ${r.code === 0 ? "done" : `failed (${r.code})`}`,
        content: `Exit code ${r.code}\n${clip(out, 4000)}${restart && r.code === 0 ? "\nThe app is running; call start_app again so it picks up the new packages." : ""}`,
        detail: clip(out, 4000)
      };
    }
  },
  {
    spec: fn(
      "start_app",
      "Start (or restart) an app's dev server and wait until it answers. Returns its URL and the latest log lines. The server keeps running until stop_app; code changes hot-reload, so you rarely need to restart.",
      { app: str("App name"), script: str("package.json script to run (default dev)") },
      ["app"]
    ),
    async run(a, ctx) {
      const apps = needApps(ctx);
      const name = String(a.app);
      const st = await apps.start(name, a.script ? String(a.script) : "dev");
      const logs = tail(apps.logs(name), 30);
      const ok = st.status === "running";
      return {
        ok,
        title: ok ? `${name} running at ${st.url}` : `${name} ${st.status === "starting" ? "did not answer within 60 s" : st.status}`,
        content: `${ok ? `Running at ${st.url}` : `Status: ${st.status}${st.exitCode !== null ? ` (exit ${st.exitCode})` : ""}`}\nRecent log:\n${clip(logs, 5000)}`,
        detail: clip(logs, 5000)
      };
    }
  },
  {
    spec: fn("app_logs", "The latest lines an app's dev server printed (server errors, requests, build errors).", { app: str("App name"), lines: { type: "number", description: "How many lines (default 80)" } }, ["app"]),
    async run(a, ctx) {
      const apps = needApps(ctx);
      const name = String(a.app);
      const st = apps.get(name);
      const lines = apps.logs(name, Math.min(Math.max(Number(a.lines) || 80, 5), 400));
      return { ok: true, title: `${name} log (${st?.status ?? "not started"})`, content: `Status: ${st?.status ?? "not started"}\n${clip(lines.join("\n"), 12_000)}`, detail: clip(lines.slice(-40).join("\n"), 4000) };
    }
  },
  {
    spec: fn("stop_app", "Stop an app's dev server.", { app: str("App name") }, ["app"]),
    async run(a, ctx) {
      needApps(ctx).stop(String(a.app));
      return { ok: true, title: `Stopped ${a.app}`, content: `Stopped ${a.app}.` };
    }
  },
  {
    spec: fn(
      "http_request",
      "Call a running app's API to prove it works, e.g. GET /api/items or POST /api/items with a JSON body. Only the app's own server can be reached.",
      { app: str("App name"), path: str("Path, e.g. /api/items"), method: str("GET (default), POST, PUT, PATCH or DELETE"), body: { description: "JSON body for POST/PUT/PATCH" } },
      ["app", "path"]
    ),
    async run(a, ctx) {
      const url = await appUrl(ctx, String(a.app), String(a.path));
      const method = String(a.method ?? "GET").toUpperCase();
      if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) throw new Error("method must be GET, POST, PUT, PATCH or DELETE.");
      const hasBody = a.body !== undefined && method !== "GET";
      const send = () =>
        fetch(url, {
        method,
        headers: hasBody ? { "content-type": "application/json" } : undefined,
        body: hasBody ? JSON.stringify(a.body) : undefined,
        signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(30_000)])
      });
      // One retry if the server was mid-restart (connection refused or reset).
      const res = await send().catch(async () => {
        await appUrl(ctx, String(a.app));
        return send();
      });
      const text = await res.text();
      return {
        ok: res.status < 500,
        title: `${method} ${String(a.path)} → ${res.status}`,
        content: `${res.status} ${res.statusText}\ncontent-type: ${res.headers.get("content-type") ?? ""}\n${clip(text, 6000)}`,
        detail: clip(text, 3000)
      };
    }
  },
  {
    spec: fn(
      "check_page",
      "Load a page of a running app in a hidden browser and report what a person would see: title, visible text, buttons and inputs, console errors and failed requests. Optionally run a short script first to act like a user (fill a form, click a button), e.g. to type into a React input use the native setter: const i=document.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'milk'); i.dispatchEvent(new Event('input',{bubbles:true})); then click the button. Use it after every front-end change; you cannot see the page otherwise.",
      { app: str("App name"), path: str("Path (default /)"), script: str("Optional JavaScript run in the page before reading it") },
      ["app"]
    ),
    async run(a, ctx) {
      const url = await appUrl(ctx, String(a.app), String(a.path ?? "/"));
      let r = await ctx.checkPage(url, { script: a.script ? String(a.script) : undefined });
      // A dev-server restart mid-load resets connections: settle and look once more.
      if (r.failedRequests.some((f) => /ERR_CONNECTION_(RESET|REFUSED)|ERR_EMPTY_RESPONSE/.test(f)) || !r.text.trim()) {
        await appUrl(ctx, String(a.app));
        r = await ctx.checkPage(url, { script: a.script ? String(a.script) : undefined });
      }
      const problems = r.consoleErrors.length + r.failedRequests.length;
      const content = [
        `Loaded: ${r.loaded} · title: ${r.title || "(none)"}`,
        `Visible text:\n${r.text || "(the page is blank)"}`,
        `Controls: ${r.controls.join(" | ") || "(none)"}`,
        `Console errors: ${r.consoleErrors.length ? `\n${r.consoleErrors.join("\n")}` : "none"}`,
        `Failed requests: ${r.failedRequests.length ? `\n${r.failedRequests.join("\n")}` : "none"}`
      ].join("\n\n");
      return {
        ok: r.loaded && !problems && !!r.text.trim(),
        title: `Checked ${String(a.path ?? "/")}: ${!r.text.trim() ? "blank page" : problems ? `${problems} problem${problems === 1 ? "" : "s"}` : "renders, no errors"}`,
        content: clip(content, 9000),
        detail: clip(content, 3000)
      };
    }
  },
  {
    spec: fn(
      "workflow_endpoints",
      "List the project's workflows as back-end endpoints for a full-stack app: each one's input ids (what to send) and output ids (what comes back). The app calls them with runWorkflow(name, inputs) in server/workflows.ts, or from the page through POST /api/workflows/<name> { inputs }.",
      {},
      []
    ),
    async run(_a, ctx) {
      if (!ctx.project()) throw new Error("No project is open.");
      const list = ctx.workflowContracts();
      if (!list.length) return { ok: true, title: "No workflows yet", content: "The project has no workflows. Build them with save_workflow first." };
      const lines = list.map(
        (c) =>
          `${c.name}: ${c.description}\n  POST /api/workflows/${c.name}  { "inputs": { ${c.inputs.map((i) => `"${i.id}": <${i.type}>`).join(", ")} } }\n  → outputs: { ${c.outputs.map((o) => `"${o.id}": <${o.type}, ${o.label}>`).join(", ")} }`
      );
      return { ok: true, title: `${list.length} workflow endpoint${list.length === 1 ? "" : "s"}`, content: lines.join("\n\n"), detail: lines.join("\n\n") };
    }
  },
  {
    spec: fn(
      "deploy",
      "Put an app or workflow online at a public URL. Deploys the project to the user's own deploy server and waits for the build. Call it after check_page shows the app works. Use target_type 'app' or 'workflow' and the name.",
      {
        target_type: str("app or workflow"),
        target_name: str("App folder name or workflow name"),
        name: str("Optional subdomain (defaults to the name)"),
        plain: { type: "boolean", description: "Only for an app the user explicitly asked to build without workflows" }
      },
      ["target_type", "target_name"]
    ),
    async run(a, ctx) {
      const ready = ctx.deployReady();
      if (!ready.configured) {
        return {
          ok: false,
          title: "Deploy needs a server",
          content: "No deploy server is configured. Ask the user to open Settings → Deploy and paste the server URL and token (run `docker compose up -d deploy` to start one; it prints a token on first boot)."
        };
      }
      const kind = String(a.target_type) === "workflow" ? "workflow" : "app";
      if (kind === "app" && a.plain !== true) {
        const gate = workflowGate(ctx, String(a.target_name));
        if ("problem" in gate) return { ok: false, title: `Not deploying ${a.target_name}`, content: gate.problem };
      }
      if (ctx.autonomy() === "ask" && !(await ctx.approve(`Deploy ${kind} ${a.target_name} to ${ready.url}?`))) throw new Error("The user declined.");
      const d = await ctx.deploy({ target: { kind, name: String(a.target_name) }, ...(a.name ? { name: String(a.name) } : {}) });
      const ok = d.status === "live";
      return {
        ok,
        title: ok ? `Deployed at ${d.url}` : `Deploy failed${d.error ? `: ${d.error.message}` : ""}`,
        content: ok ? `Live at ${d.url}` : `Status: ${d.status}${d.error ? `\n${d.error.message}` : ""}`
      };
    }
  },
  {
    spec: fn(
      "open_preview",
      "Show a running app to the user in a Preview tab inside Polymuse. Call it when the app works. It refuses an app whose code runs no workflow, or calls a workflow the project doesn't have.",
      {
        app: str("App name"),
        path: str("Path to open (default /)"),
        plain: { type: "boolean", description: "Only when the user explicitly asked for an app without workflows" }
      },
      ["app"]
    ),
    async run(a, ctx) {
      const name = String(a.app);
      const gate = a.plain === true ? { used: [] as string[] } : workflowGate(ctx, name);
      if ("problem" in gate) return { ok: false, title: `${name} has no workflows behind it`, content: gate.problem };
      const url = await appUrl(ctx, name, String(a.path ?? "/"));
      ctx.open({ kind: "preview", path: name, url });
      return {
        ok: true,
        title: `Opened ${name} in Preview`,
        content: `The user now sees ${url} in a Preview tab.${gate.used.length ? ` Workflows behind it: ${gate.used.join(", ")}. Tell the user they can open these on the canvas; changing a block changes the app.` : ""}`
      };
    }
  }
];
