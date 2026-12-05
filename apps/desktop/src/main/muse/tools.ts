/**
 * Muse's tools. Each one maps onto an existing main-process service (Project, GatewayManager,
 * the MCP client). Every path goes through Project.resolve, so nothing escapes the project.
 */
import { exec } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { DeployRequest, Deployment, GatewayState, ModuleLanguage, MuseCall, ProjectInfo } from "@polymuse/ide-protocol";
import { McpConnection, encodeToolArguments, normalizeToolResult, toolToFunction } from "@polymuse/integrations";
import type { GatewayManager, ProjectRuntime } from "@polymuse/runtime";
import type { AppProcesses } from "@polymuse/runtime";
import type { PageReport } from "../page-check";
import type { WorkflowContract } from "@polymuse/runtime";
import { APP_TOOLS } from "./app-tools";
import { LANGUAGES, languageInfo } from "@polymuse/runtime";
import type { Project } from "../project";
import type { ToolSpec } from "./model";
import { parseWorkflowDocument } from "@polymuse/core";
import { WORKFLOW_TOOLS } from "./workflow-tools";

/** Original content of every file a turn touched (null = the file did not exist). */
export class Snapshot {
  readonly originals = new Map<string, string | null>();
  readonly createdDirs = new Set<string>();
  record(abs: string) {
    if (this.originals.has(abs)) return;
    this.originals.set(abs, existsSync(abs) && statSync(abs).isFile() ? readFileSync(abs, "utf8") : null);
  }
}

export interface ToolContext {
  project(): Project | null;
  gateways(): GatewayManager | null;
  openProject(root: string): Promise<ProjectInfo>;
  projectsDir(): string;
  autonomy(): "ask" | "auto";
  approve(message: string): Promise<boolean>;
  snapshot: Snapshot;
  signal: AbortSignal;
  /** Ask the renderer to show something (a workflow on the canvas, a file). */
  open(target: { kind: "workflow" | "file" | "preview"; path: string; app?: boolean; url?: string }): void;
  /** Full-stack app dev servers for the open project. */
  apps(): AppProcesses | null;
  /** Load a localhost page in a hidden window and report what renders. */
  checkPage(url: string, opts?: { script?: string }): Promise<PageReport>;
  /** Each saved workflow's inputs and outputs, as the workflow API sees them. */
  workflowContracts(): WorkflowContract[];
  /** The open project's runner, database, secrets and run history. */
  runtime(): ProjectRuntime | null;
  /** True when Settings → Deploy has a server URL and token. */
  deployReady(): { configured: boolean; url: string };
  /** Deploy one target to the deploy server; resolves when it is live or failed. */
  deploy(req: DeployRequest): Promise<Deployment>;
}

export interface ToolOutcome {
  ok: boolean;
  /** What the model sees. */
  content: string;
  /** One line for the tool row in the UI. */
  title: string;
  /** Optional detail the UI shows when the row is expanded. */
  detail?: string;
  /** For call_function: the real arguments and result, rendered as tables/charts/plots. */
  call?: MuseCall;
}

const IMAGE_URL = /^data:image\/([a-z+.-]+)[;,]/i;
const SVG_TEXT = /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i;

/** Collections cross MCP as JSON text; turn them back into values for display. */
function decodeJson(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!(t.startsWith("[") || t.startsWith("{"))) return v;
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
}

/**
 * JSON for the model with images swapped for a short note: a base64 plot is useless to the
 * model and would burn tens of thousands of tokens.
 */
export function forModel(v: unknown): string {
  const d = decodeJson(v);
  const fig = d && typeof d === "object" && !Array.isArray(d) ? (d as { data?: unknown; layout?: unknown }) : null;
  if (fig && Array.isArray(fig.data) && fig.data.length && fig.data.every((t) => t && typeof t === "object")) {
    const traces = fig.data as { type?: string; name?: string; x?: unknown[]; y?: unknown[] }[];
    const parts = traces.map((t) => `${t.type ?? "scatter"}${t.name ? ` "${t.name}"` : ""}${Array.isArray(t.x ?? t.y) ? ` (${(t.x ?? t.y)!.length} points)` : ""}`);
    const title = (fig.layout as { title?: { text?: string } | string } | undefined)?.title;
    const t = typeof title === "string" ? title : title?.text;
    return JSON.stringify(`[interactive Plotly chart${t ? ` "${t}"` : ""}: ${parts.join(", ")}: shown to the user]`);
  }
  return JSON.stringify(d, (_k, x) => {
    if (typeof x !== "string") return x;
    const m = IMAGE_URL.exec(x);
    if (m) return `[image/${m[1]}, ${Math.round((x.length * 3) / 4 / 1024)} KB: shown to the user as a picture]`;
    if (SVG_TEXT.test(x)) return `[SVG image, ${Math.round(x.length / 1024)} KB: shown to the user as a picture]`;
    return x;
  });
}

const decodeArgs = (args: Record<string, unknown>) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, decodeJson(v)]));

type Args = Record<string, unknown>;
interface ToolDef {
  spec: ToolSpec;
  run(args: Args, ctx: ToolContext): Promise<ToolOutcome>;
}

const clip = (s: string, n = 12_000) => (s.length > n ? `${s.slice(0, n)}\n… [${s.length - n} more characters cut]` : s);
/** One readable line for a transcript title: whitespace collapsed, cut with an ellipsis. */
const short = (s: string, n = 160) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolSpec {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } };
}
const str = (description: string) => ({ type: "string", description });

function need(ctx: ToolContext): Project {
  const p = ctx.project();
  if (!p) throw new Error("No project is open. Call create_project first.");
  return p;
}

function moduleState(ctx: ToolContext, name: string): GatewayState {
  const gw = ctx.gateways();
  const st = gw?.list().find((s) => s.module === name);
  if (!st) throw new Error(`No module called "${name}". Call project_info to see the modules.`);
  return st;
}

/** Recent Gateway output without its ASCII banner, with error lines pulled to the top. */
function logTail(ctx: ToolContext, name: string, n = 25): string {
  const lines = (ctx.gateways()?.logs(name) ?? [])
    .map((l) => l.text)
    .filter((t) => t.trim() && !/^[\s|_\\/`'(),.<>-]*$/.test(t) && !/^\s*\\__,|^\s*__\/ \||^\s*\|___\//.test(t));
  const recent = lines.slice(-n);
  const errors = lines.filter((t) => /\[Error\]|Error:|Error |Exception|Traceback|denied|quota/i.test(t)).slice(-6);
  const extra = errors.filter((e) => !recent.includes(e));
  return [...(extra.length ? ["Errors:", ...extra, "---"] : []), ...recent].join("\n");
}

/** Waits until the module's Gateway settles (running or failed), allowing for a pending auto-restart. */
async function settle(ctx: ToolContext, name: string, timeoutMs = 300_000): Promise<GatewayState> {
  await sleep(2_000); // a file change restarts the Gateway after a short debounce
  const t0 = Date.now();
  let st = moduleState(ctx, name);
  let kicked = false;
  while (Date.now() - t0 < timeoutMs) {
    if (ctx.signal.aborted) throw new Error("Stopped");
    st = moduleState(ctx, name);
    if (st.status === "running" || st.status === "failed") return st;
    if (st.status === "stopped") {
      if (kicked) return st;
      kicked = true;
      // Not started yet (or stopped by the user): start it and keep waiting.
      await ctx.gateways()?.start(name).catch(() => {});
      continue;
    }
    await sleep(1_000);
  }
  return st;
}

async function withMcp<T>(url: string, f: (c: McpConnection) => Promise<T>): Promise<T> {
  const c = await McpConnection.connect(url, { clientName: "polymuse-muse" });
  try {
    return await f(c);
  } finally {
    await c.close().catch(() => {});
  }
}

function slug(s: string) {
  return s.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
}

const TOOLS: ToolDef[] = [
  {
    spec: fn("project_info", "Where you are: the open project (if any), its modules and their Gateway status, and which languages have a working toolchain on this machine. Call this first.", {}, []),
    async run(_a, ctx) {
      const langs = (await languageInfo()).map((l) => ({ id: l.id, available: l.available, detail: l.detail }));
      const p = ctx.project();
      if (!p) return { ok: true, title: "Project info: no project open", content: JSON.stringify({ projectOpen: false, languages: langs }, null, 1) };
      const states = ctx.gateways()?.list() ?? [];
      const modules = p.manifest.modules.map((m) => {
        const s = states.find((x) => x.module === m.name);
        return { name: m.name, language: m.language, dir: m.dir, entry: `${m.dir}/${m.entry}`, gateway: s?.status, error: s?.error };
      });
      return {
        ok: true,
        title: `Project info: ${p.manifest.name}, ${modules.length} module${modules.length === 1 ? "" : "s"}`,
        content: JSON.stringify(
          {
            projectOpen: true,
            name: p.manifest.name,
            root: p.root,
            modules,
            workflows: ctx.runtime()?.runner.names() ?? [],
            databaseTables: (() => {
              try {
                return ctx.runtime()?.system.describe().map((t) => t.table) ?? [];
              } catch (e) {
                return [`(database problem: ${e instanceof Error ? e.message : e})`];
              }
            })(),
            languages: langs
          },
          null,
          1
        )
      };
    }
  },
  {
    spec: fn(
      "create_project",
      "Create a new empty Polymuse project in the user's Polymuse projects folder and open it. Only when no project is open.",
      { name: str("Short project name, e.g. payment-risk") },
      ["name"]
    ),
    async run(a, ctx) {
      if (ctx.project()) throw new Error("A project is already open; work inside it.");
      const base = ctx.projectsDir();
      mkdirSync(base, { recursive: true });
      let dir = path.join(base, slug(String(a.name)));
      for (let i = 2; existsSync(dir) && readdirSync(dir).length; i++) dir = path.join(base, `${slug(String(a.name))}-${i}`);
      mkdirSync(dir, { recursive: true });
      const info = await ctx.openProject(dir);
      return { ok: true, title: `Created project ${info.manifest.name}`, content: `Created and opened ${dir}` };
    }
  },
  {
    spec: fn("list_files", "List the project's files (relative paths). Build output and caches are hidden.", { path: str("Optional folder to list, e.g. modules/risk") }, []),
    async run(a, ctx) {
      const p = need(ctx);
      const out: string[] = [];
      const walk = (nodes: ReturnType<Project["tree"]>) => {
        for (const n of nodes) {
          if (out.length >= 400) return;
          if (n.type === "file") out.push(n.path);
          else walk(n.children ?? []);
        }
      };
      walk(p.tree());
      const prefix = a.path ? String(a.path).replace(/^\/+|\/+$/g, "") + "/" : "";
      const files = prefix ? out.filter((f) => f.startsWith(prefix)) : out;
      return { ok: true, title: `Listed ${files.length} file${files.length === 1 ? "" : "s"}${prefix ? ` in ${prefix}` : ""}`, content: files.join("\n") || "(no files)" };
    }
  },
  {
    spec: fn("read_file", "Read a project file.", { path: str("Project-relative path") }, ["path"]),
    async run(a, ctx) {
      const content = await need(ctx).read(String(a.path));
      return { ok: true, title: `Read ${a.path}`, content: clip(content, 40_000) };
    }
  },
  {
    spec: fn(
      "write_file",
      "Create or overwrite a project file with the full content. Writing inside a module restarts its Gateway automatically; then call check_module.",
      { path: str("Project-relative path"), content: str("The complete file content") },
      ["path", "content"]
    ),
    async run(a, ctx) {
      const p = need(ctx);
      const rel = String(a.path);
      if (ctx.autonomy() === "ask" && !(await ctx.approve(`Write ${rel}?`))) throw new Error("The user declined this write.");
      guardWorkflowFile(rel, String(a.content));
      const abs = p.resolve(rel);
      ctx.snapshot.record(abs);
      const before = ctx.snapshot.originals.get(abs);
      await p.write(rel, String(a.content));
      const lines = String(a.content).split("\n").length;
      return { ok: true, title: `${before == null ? "Created" : "Wrote"} ${rel} (${lines} lines)`, content: `Wrote ${rel}`, detail: clip(String(a.content), 4_000) };
    }
  },
  {
    spec: fn(
      "edit_file",
      "Replace one exact, unique snippet in a project file. old_string must match exactly once (include enough surrounding lines).",
      { path: str("Project-relative path"), old_string: str("Exact text to replace"), new_string: str("Replacement text") },
      ["path", "old_string", "new_string"]
    ),
    async run(a, ctx) {
      const p = need(ctx);
      const rel = String(a.path);
      const text = await p.read(rel);
      const old = String(a.old_string);
      const count = old ? text.split(old).length - 1 : 0;
      if (count !== 1) throw new Error(count === 0 ? `old_string was not found in ${rel}. Read the file again and copy the text exactly.` : `old_string matches ${count} times in ${rel}; include more context so it is unique.`);
      if (ctx.autonomy() === "ask" && !(await ctx.approve(`Edit ${rel}?`))) throw new Error("The user declined this edit.");
      const next = text.replace(old, String(a.new_string));
      guardWorkflowFile(rel, next);
      ctx.snapshot.record(p.resolve(rel));
      await p.write(rel, next);
      return { ok: true, title: `Edited ${rel}`, content: `Edited ${rel}`, detail: `- ${old}\n+ ${String(a.new_string)}` };
    }
  },
  {
    spec: fn("delete_path", "Move a project file or folder to the trash. The user must approve.", { path: str("Project-relative path") }, ["path"]),
    async run(a, ctx) {
      const p = need(ctx);
      const rel = String(a.path);
      const abs = p.resolve(rel);
      if (!existsSync(abs)) throw new Error(`${rel} does not exist`);
      if (!(await ctx.approve(`Delete ${rel}? It goes to the trash.`))) throw new Error("The user declined the delete.");
      if (statSync(abs).isFile()) ctx.snapshot.record(abs);
      await p.remove(rel);
      return { ok: true, title: `Deleted ${rel}`, content: `Moved ${rel} to the trash` };
    }
  },
  {
    spec: fn(
      "create_module",
      "Scaffold a new module (one folder, one class whose public static methods become functions) from the language template, then start its Gateway. Returns the template's entry file: keep its structure and conventions.",
      {
        name: str("Module name: lowercase letters, digits and dashes, e.g. risk-scoring"),
        language: { type: "string", enum: Object.keys(LANGUAGES), description: "Module language" }
      },
      ["name", "language"]
    ),
    async run(a, ctx) {
      const p = need(ctx);
      const language = String(a.language) as ModuleLanguage;
      const info = (await languageInfo()).find((l) => l.id === language);
      if (info && !info.available) throw new Error(`${info.label} can't be used on this machine: ${info.detail}`);
      ctx.snapshot.record(p.resolve("polymuse.json"));
      const m = p.createModule({ name: String(a.name), language });
      const dir = p.resolve(m.dir);
      ctx.snapshot.createdDirs.add(dir);
      const files: string[] = [];
      const walk = (d: string) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const f = path.join(d, e.name);
          if (e.isDirectory()) walk(f);
          else {
            ctx.snapshot.originals.set(f, null);
            files.push(p.rel(f));
          }
        }
      };
      walk(dir);
      void ctx.gateways()?.start(m.name);
      const entry = await p.read(`${m.dir}/${m.entry}`);
      return {
        ok: true,
        title: `Created ${LANGUAGES[language].label} module ${m.name}`,
        content: `Created module ${m.name} (${language}) with files:\n${files.join("\n")}\n\nEntry file ${m.dir}/${m.entry}:\n${entry}`
      };
    }
  },
  {
    spec: fn(
      "check_module",
      "Wait for a module's Gateway to finish building/starting, then report its status, its functions (name and parameters) and recent log lines. Call after every change to a module.",
      { module: str("Module name") },
      ["module"]
    ),
    async run(a, ctx) {
      const name = String(a.module);
      const st = await settle(ctx, name);
      if (st.status !== "running") {
        const logs = logTail(ctx, name);
        return { ok: false, title: `${name}: Gateway ${st.status}`, content: `Gateway is ${st.status}. ${st.error ?? ""}\nRecent log:\n${logs}`, detail: logs };
      }
      const tools = await withMcp(st.mcpUrl, (c) => c.listTools());
      const fns = tools.map((t) => {
        const props = ((t.inputSchema as { properties?: Record<string, { type?: unknown }> } | undefined)?.properties ?? {}) as Record<string, { type?: unknown }>;
        return `${t.name}(${Object.entries(props).map(([k, v]) => `${k}: ${JSON.stringify(v.type ?? "any")}`).join(", ")})`;
      });
      return {
        ok: true,
        title: `${name}: running, ${fns.length} function${fns.length === 1 ? "" : "s"}`,
        content: `Gateway running at ${st.mcpUrl}. Functions:\n${fns.join("\n") || "(none: check the class and method signatures)"}`,
        detail: fns.join("\n")
      };
    }
  },
  {
    spec: fn("restart_module", "Rebuild and restart a module's Gateway, then report like check_module.", { module: str("Module name") }, ["module"]),
    async run(a, ctx) {
      const name = String(a.module);
      moduleState(ctx, name);
      await ctx.gateways()?.restart(name);
      return TOOLS.find((t) => t.spec.function.name === "check_module")!.run(a, ctx);
    }
  },
  {
    spec: fn(
      "call_function",
      "Call one of a module's functions over MCP, exactly as a workflow node would, and return its result. Use it to prove each function works. Pass arrays and objects as normal JSON values in arguments; Polymuse encodes them for the wire.",
      {
        module: str("Module name"),
        function: str("Function (method) name"),
        arguments: { type: "object", description: "Argument values keyed by parameter name", additionalProperties: true }
      },
      ["module", "function", "arguments"]
    ),
    async run(a, ctx) {
      const name = String(a.module);
      const fnName = String(a.function);
      const st = moduleState(ctx, name);
      if (st.status !== "running") throw new Error(`The ${name} Gateway is ${st.status}. Call check_module first.\n${st.error ?? ""}`);
      const args = (a.arguments && typeof a.arguments === "object" ? a.arguments : {}) as Record<string, never>;
      const shown = `${fnName}(${Object.values(args).map((v) => clip(JSON.stringify(v), 40)).join(", ")})`;
      try {
        const value = await withMcp(st.mcpUrl, async (c) => {
          const tools = await c.listTools();
          const tool = tools.find((t) => t.name === fnName) ?? tools.find((t) => t.name.toLowerCase() === fnName.toLowerCase());
          if (!tool) throw new Error(`No function "${fnName}" in ${name}. Available: ${tools.map((t) => t.name).join(", ") || "none"}`);
          const now = new Date().toISOString();
          const def = toolToFunction(tool, {
            id: `mod:${name}`,
            name,
            language: st.language as never,
            integration: "mcp",
            endpoint: st.mcpUrl,
            enabled: true,
            createdAt: now,
            updatedAt: now
          });
          const result = await c.callTool(tool.name, encodeToolArguments(def, args) as Record<string, unknown>, { timeoutMs: 60_000 });
          return normalizeToolResult(result, def);
        });
        const out = clip(forModel(value), 2_000);
        const decoded = decodeJson(value);
        // Plots can be big; past a few MB the window gets a note instead of the value.
        const fits = JSON.stringify(decoded ?? null).length < 4_000_000;
        const call: MuseCall = { module: name, fn: fnName, args: decodeArgs(args), ...(fits ? { result: decoded } : {}) };
        return { ok: true, title: `${shown} → ${short(out, 120)}`, content: `Result: ${out}`, call };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const logs = logTail(ctx, name, 15);
        return { ok: false, title: `${shown} failed`, content: `Call failed: ${msg}\nRecent Gateway log:\n${logs}`, detail: msg, call: { module: name, fn: fnName, args: decodeArgs(args) } };
      }
    }
  },
  {
    spec: fn(
      "open_app",
      "Show a saved workflow to the user as an app (its form, a Run button and the results) and run it once. Call it after run_workflow succeeded, for workflows saved with an app block.",
      { name: str("Workflow name") },
      ["name"]
    ),
    async run(a, ctx) {
      const p = need(ctx);
      const rel = `workflows/${slug(String(a.name))}.polymuse.json`;
      const parsed = parseWorkflowDocument(JSON.parse(await p.read(rel)));
      if (!parsed.ok) throw new Error(`${rel} is not a valid workflow: ${parsed.issues[0]}`);
      ctx.open({ kind: "workflow", path: rel, app: true });
      const title = parsed.document.app?.title ?? parsed.document.name;
      return { ok: true, title: `Opened the ${title} app`, content: `The ${title} app is open and running. The user can change the inputs and press Run; "Edit workflow" goes back to the blocks.` };
    }
  },
  {
    spec: fn(
      "run_command",
      "Run a shell command in the project folder (PowerShell on Windows, sh elsewhere), e.g. to install a package. The user must approve. 120 s timeout.",
      { command: str("The command line") },
      ["command"]
    ),
    async run(a, ctx) {
      const p = need(ctx);
      const command = String(a.command);
      if (!(await ctx.approve(`Run this command in the project folder?\n${command}`))) throw new Error("The user declined the command.");
      const shell = process.platform === "win32" ? "powershell.exe" : "/bin/sh";
      const out = await new Promise<{ code: number; text: string }>((resolve) => {
        exec(command, { cwd: p.root, shell, timeout: 120_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
          resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, text: `${stdout}${stderr ? `\n${stderr}` : ""}` });
        });
      });
      return { ok: out.code === 0, title: `$ ${short(command, 80)} → exit ${out.code}`, content: `Exit code ${out.code}\n${clip(out.text, 8_000)}`, detail: clip(out.text, 4_000) };
    }
  }
];

TOOLS.push(...(WORKFLOW_TOOLS as ToolDef[]), ...(APP_TOOLS as ToolDef[]));
export const toolSpecs: ToolSpec[] = TOOLS.map((t) => t.spec);

/** Checks arguments against the tool's declared required fields and primitive types. */
function validate(spec: ToolSpec, args: Args): string | null {
  const params = spec.function.parameters as { properties: Record<string, { type?: string; enum?: string[] }>; required: string[] };
  for (const r of params.required) if (args[r] === undefined || args[r] === null) return `Missing required argument "${r}".`;
  for (const [k, v] of Object.entries(args)) {
    const p = params.properties[k];
    if (!p) continue;
    if (p.type === "string" && typeof v !== "string") return `Argument "${k}" must be a string.`;
    if (p.type === "object" && (typeof v !== "object" || Array.isArray(v))) return `Argument "${k}" must be an object.`;
    if (p.enum && !p.enum.includes(String(v))) return `Argument "${k}" must be one of: ${p.enum.join(", ")}.`;
  }
  return null;
}

/** A workflow file written by hand must still load; otherwise point at the tools made for it. */
function guardWorkflowFile(rel: string, content: string) {
  if (!/(^|\/)workflows\/[^/]+\.polymuse\.json$/.test(rel.replace(/\\/g, "/"))) return;
  let parsed: ReturnType<typeof parseWorkflowDocument>;
  try {
    parsed = parseWorkflowDocument(JSON.parse(content));
  } catch (e) {
    throw new Error(`Not written: ${rel} would not be valid JSON (${e instanceof Error ? e.message : e}). Change workflows with edit_workflow or save_workflow instead of editing the file.`);
  }
  if (!parsed.ok) throw new Error(`Not written: ${rel} would not be a valid workflow (${parsed.issues.slice(0, 4).join("; ")}). Change workflows with edit_workflow or save_workflow instead of editing the file.`);
}

/** Models often send a list or object argument as JSON text ("[{…}]"); accept it as what the schema asks for. */
export function decodeJsonArgs(spec: ToolSpec, args: Args): Args {
  const props = (spec.function.parameters as { properties?: Record<string, { type?: string }> }).properties ?? {};
  const out: Args = { ...args };
  for (const [k, v] of Object.entries(out)) {
    const want = props[k]?.type;
    if (typeof v !== "string" || (want !== "array" && want !== "object")) continue;
    try {
      const parsed = JSON.parse(v);
      if (want === "array" ? Array.isArray(parsed) : parsed && typeof parsed === "object" && !Array.isArray(parsed)) out[k] = parsed;
    } catch {
      /* leave it: validation explains */
    }
  }
  return out;
}

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = TOOLS.find((t) => t.spec.function.name === name);
  if (!tool) return { ok: false, title: `Unknown tool ${name}`, content: `There is no tool called ${name}.` };
  let args: Args;
  try {
    args = rawArgs.trim() ? (JSON.parse(rawArgs) as Args) : {};
  } catch {
    return { ok: false, title: `${name}: invalid arguments`, content: "The arguments were not valid JSON (possibly cut off). Send the call again with complete JSON." };
  }
  args = decodeJsonArgs(tool.spec, args);
  const problem = validate(tool.spec, args);
  if (problem) return { ok: false, title: `${name}: invalid arguments`, content: problem };
  try {
    return await tool.run(args, ctx);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, title: `${name} failed: ${short(msg)}`, content: `Error: ${msg}`, ...(msg.length > 160 || msg.includes("\n") ? { detail: msg } : {}) };
  }
}

/** Restore every file a turn touched. Files that did not exist are deleted; created module folders are removed if empty. */
export function restore(snapshot: Snapshot, write: (abs: string, content: string) => void) {
  for (const [abs, original] of snapshot.originals) {
    if (original === null) rmSync(abs, { force: true });
    else write(abs, original);
  }
  for (const d of snapshot.createdDirs) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      /* in use (gg cache); leave it */
    }
  }
}
