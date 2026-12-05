/**
 * Muse's tools. Each one maps onto an existing main-process service (Project, GatewayManager,
 * the MCP client). Every path goes through Project.resolve, so nothing escapes the project.
 */
import { exec } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { DeployRequest, Deployment, GatewayState, ModuleLanguage, MuseCall, ProjectInfo } from "@polymuse/ide-protocol";
import { McpConnection, encodeToolArguments, normalizeToolResult, toolToFunction } from "@polymuse/integrations";
import type { GatewayManager } from "@polymuse/runtime";
import type { AppProcesses } from "@polymuse/runtime";
import type { PageReport } from "../page-check";
import type { WorkflowContract } from "@polymuse/runtime";
import { APP_TOOLS } from "./app-tools";
import { LANGUAGES, languageInfo } from "@polymuse/runtime";
import type { Project } from "../project";
import type { ToolSpec } from "./model";
import { parseWorkflowDocument, type WorkflowDocument } from "@polymuse/core";
import { runHeadless } from "@polymuse/execution-host/src/runtime";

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

function logTail(ctx: ToolContext, name: string, n = 25): string {
  return (ctx.gateways()?.logs(name) ?? [])
    .slice(-n)
    .map((l) => l.text)
    .join("\n");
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
        content: JSON.stringify({ projectOpen: true, name: p.manifest.name, root: p.root, modules, languages: langs }, null, 1)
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
      ctx.snapshot.record(p.resolve(rel));
      await p.write(rel, text.replace(old, String(a.new_string)));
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
      "save_workflow",
      "Create or replace a workflow (a graph of functions) in workflows/<name>.polymuse.json and show it on the canvas. Input nodes hold values, function nodes call module functions, output nodes display results. Connect node outputs to function parameters. Check the modules first so every function exists.",
      {
        name: str("Workflow name, e.g. payment-risk"),
        description: str("One plain sentence saying what the workflow does"),
        nodes: {
          type: "array",
          description: "The nodes. Each needs a unique id (short, lowercase).",
          items: {
            type: "object",
            properties: {
              id: str("Unique node id, e.g. payments"),
              kind: { type: "string", enum: ["input", "function", "output"] },
              label: str("Human label shown on the canvas, e.g. Payments"),
              function: str("For kind=function: module.function, e.g. risk-py.detect_outliers"),
              type: {
                type: "string",
                enum: ["number", "text", "list", "json", "visual", "table", "chart"],
                description: "For input: number, text, list (of numbers) or json. For output: visual (best default: shows plots/images, labelled charts and tables, switchable), table, chart (plain number list), text or json."
              },
              value: { description: "For kind=input: the value it holds" },
              inputs: { type: "object", description: "For kind=function: fixed values for parameters that are not connected, e.g. {\"threshold\": 2}", additionalProperties: true }
            },
            required: ["id", "kind"]
          }
        },
        connections: {
          type: "array",
          description: "Wires. from = a node id (its result); to = node.parameter for a function, or just the node id for an output.",
          items: { type: "object", properties: { from: str("Source node id"), to: str("Target, e.g. flag.values or show") }, required: ["from", "to"] }
        },
        app: {
          type: "object",
          description:
            "Optional. Makes the workflow usable as an app: a screen with a form (the input nodes), a Run button and the results (the output nodes). Give it whenever the user asks for an app, a tool or a calculator.",
          properties: {
            title: str("App title, e.g. Loan calculator"),
            description: str("One sentence telling the user what to enter and what they get"),
            inputs: { type: "array", items: { type: "string" }, description: "Input node ids in form order (default: all, top to bottom)" },
            outputs: { type: "array", items: { type: "string" }, description: "Output node ids in display order (default: all)" },
            autoRun: { type: "boolean", description: "Re-run automatically when an input changes. Use for fast, cheap workflows." }
          }
        }
      },
      ["name", "description", "nodes", "connections"]
    ),
    async run(a, ctx) {
      const p = need(ctx);
      const name = slug(String(a.name));
      const rel = `workflows/${name}.polymuse.json`;
      const nodesIn = (Array.isArray(a.nodes) ? a.nodes : []) as Record<string, unknown>[];
      const conns = (Array.isArray(a.connections) ? a.connections : []) as { from: string; to: string }[];
      if (!nodesIn.length) throw new Error("A workflow needs at least one node.");
      const ids = new Set<string>();
      const problems: string[] = [];
      const native = (n: string) => `polymuse.native::${n}`;
      const INPUT: Record<string, string> = { number: "number_input", text: "text_input", list: "array_input", json: "json_input" };
      const OUTPUT: Record<string, string> = { visual: "visual_output", image: "visual_output", text: "text_output", json: "json_output", table: "table_output", chart: "chart_output" };
      const modulesUsed = new Set<string>();
      const paramsOf = new Map<string, Set<string>>();

      // Discover each referenced module's functions once.
      const catalog = new Map<string, Map<string, string[]>>();
      for (const n of nodesIn) {
        if (n.kind !== "function") continue;
        const [mod] = String(n.function ?? "").split(".");
        if (!mod || catalog.has(mod)) continue;
        try {
          const st = moduleState(ctx, mod);
          if (st.status !== "running") {
            problems.push(`Module ${mod} is ${st.status}; call check_module first.`);
            continue;
          }
          const tools = await withMcp(st.mcpUrl, (c) => c.listTools());
          catalog.set(mod, new Map(tools.map((t) => [t.name, Object.keys(((t.inputSchema as { properties?: object }) ?? {}).properties ?? {})])));
        } catch (e) {
          problems.push(e instanceof Error ? e.message : String(e));
        }
      }

      const nodes: WorkflowDocument["nodes"] = [];
      for (const n of nodesIn) {
        const id = String(n.id ?? "").trim();
        if (!id || ids.has(id)) {
          problems.push(`Node id "${id}" is missing or repeated.`);
          continue;
        }
        ids.add(id);
        const label = n.label ? String(n.label) : undefined;
        if (n.kind === "input") {
          const t = String(n.type ?? (Array.isArray(n.value) ? "list" : typeof n.value === "number" ? "number" : typeof n.value === "string" ? "text" : "json"));
          if (!INPUT[t]) problems.push(`Input ${id}: type must be number, text, list or json.`);
          nodes.push({ id, functionId: native(INPUT[t] ?? "json_input"), label, position: { x: 0, y: 0 }, parameters: { value: (n.value ?? null) as never }, config: {} });
          paramsOf.set(id, new Set());
        } else if (n.kind === "output") {
          const t = String(n.type ?? "visual");
          if (!OUTPUT[t]) problems.push(`Output ${id}: type must be visual, table, chart, text or json.`);
          nodes.push({ id, functionId: native(OUTPUT[t] ?? "json_output"), label, position: { x: 0, y: 0 }, parameters: {}, config: {} });
          paramsOf.set(id, new Set(["value"]));
        } else if (n.kind === "function") {
          const [mod, fnName] = String(n.function ?? "").split(".");
          if (!mod || !fnName) {
            problems.push(`Function node ${id}: "function" must be module.function.`);
            continue;
          }
          const fns = catalog.get(mod);
          const params = fns?.get(fnName);
          if (fns && !params) problems.push(`Function node ${id}: ${mod} has no function ${fnName}. It has: ${[...fns.keys()].join(", ")}.`);
          const inputs = (n.inputs && typeof n.inputs === "object" ? n.inputs : {}) as Record<string, never>;
          for (const k of Object.keys(inputs)) if (params && !params.includes(k)) problems.push(`Function node ${id}: ${fnName} has no parameter "${k}" (it has ${params.join(", ") || "none"}).`);
          modulesUsed.add(mod);
          nodes.push({ id, functionId: `mod:${mod}::${fnName}`, label, position: { x: 0, y: 0 }, parameters: inputs, config: {} });
          paramsOf.set(id, new Set(params ?? Object.keys(inputs)));
        } else problems.push(`Node ${id}: kind must be input, function or output.`);
      }

      const edges: WorkflowDocument["edges"] = [];
      conns.forEach((c, i) => {
        const from = String(c.from ?? "").split(".")[0];
        const [toNode, toParamRaw] = String(c.to ?? "").split(".");
        const target = nodes.find((n) => n.id === toNode);
        const toParam = toParamRaw ?? (target?.functionId.startsWith("polymuse.native::") ? "value" : "");
        if (!ids.has(from)) problems.push(`Connection ${i + 1}: no node "${from}".`);
        if (!target) problems.push(`Connection ${i + 1}: no node "${toNode}".`);
        else if (!toParam) problems.push(`Connection ${i + 1}: say which parameter of ${toNode} to feed, e.g. ${toNode}.values.`);
        else if (paramsOf.get(toNode)?.size && !paramsOf.get(toNode)!.has(toParam)) problems.push(`Connection ${i + 1}: ${toNode} has no parameter "${toParam}".`);
        edges.push({ id: `e${i + 1}`, sourceNodeId: from, sourceOutput: "result", targetNodeId: toNode, targetParameter: toParam });
      });

      // Layout: columns by longest path from the inputs, rows in declaration order.
      const depth = new Map<string, number>(nodes.map((n) => [n.id, 0]));
      for (let k = 0; k <= nodes.length; k++)
        for (const e of edges) depth.set(e.targetNodeId, Math.max(depth.get(e.targetNodeId) ?? 0, (depth.get(e.sourceNodeId) ?? 0) + 1));
      if ([...depth.values()].some((d) => d > nodes.length)) problems.push("The connections form a loop; a workflow must flow one way.");
      // Charts, plots and tables grow once a run fills them; leave room so they don't cover the next node.
      const tall = new Set(["visual_output", "chart_output", "table_output"].map(native));
      const nextY = new Map<number, number>();
      for (const n of nodes) {
        const d = Math.min(depth.get(n.id) ?? 0, 50);
        const y = nextY.get(d) ?? 0;
        nextY.set(d, y + (tall.has(n.functionId) ? 420 : 200));
        n.position = { x: d * 340, y };
      }
      // The app screen: which inputs and outputs it shows, in what order.
      let app: WorkflowDocument["app"];
      if (a.app && typeof a.app === "object" && !Array.isArray(a.app)) {
        const raw = a.app as Record<string, unknown>;
        const kindOf = (id: string) => nodesIn.find((n) => String(n.id) === id)?.kind;
        const ids = (v: unknown, kind: "input" | "output") => {
          if (!Array.isArray(v)) return undefined;
          const list = v.map(String);
          for (const id of list) if (kindOf(id) !== kind) problems.push(`app.${kind}s: "${id}" is not an ${kind} node.`);
          return list;
        };
        app = {
          title: raw.title ? String(raw.title) : undefined,
          description: raw.description ? String(raw.description) : undefined,
          inputs: ids(raw.inputs, "input"),
          outputs: ids(raw.outputs, "output"),
          autoRun: raw.autoRun === true ? true : undefined
        };
        if (!nodesIn.some((n) => n.kind === "output")) problems.push("An app needs at least one output node to show results.");
      }
      if (problems.length) throw new Error(`The workflow was not saved:\n- ${problems.join("\n- ")}`);

      const now = new Date().toISOString();
      let existing: Partial<WorkflowDocument> = {};
      try {
        existing = JSON.parse(await p.read(rel)) as WorkflowDocument;
      } catch {
        /* new workflow */
      }
      const doc = {
        schemaVersion: 1 as const,
        id: existing.id ?? `wf_${name.replace(/-/g, "_")}`,
        name,
        description: String(a.description ?? ""),
        ...(app ? { app } : {}),
        services: [...modulesUsed].map((m) => ({
          id: `mod:${m}`,
          name: m,
          language: (p.module(m)?.language ?? "unknown") as never,
          integration: "mcp" as const,
          endpoint: "http://127.0.0.1:0/mcp",
          enabled: true,
          createdAt: now,
          updatedAt: now
        })),
        nodes,
        edges,
        viewport: { x: 40, y: 40, zoom: 0.8 },
        createdAt: existing.createdAt ?? now,
        updatedAt: now
      };
      const parsed = parseWorkflowDocument(doc);
      if (!parsed.ok) throw new Error(`The workflow was not saved: ${parsed.issues.join("; ")}`);
      if (ctx.autonomy() === "ask" && !(await ctx.approve(`Save workflow ${rel}?`))) throw new Error("The user declined this write.");
      ctx.snapshot.record(p.resolve(rel));
      await p.write(rel, JSON.stringify(doc, null, 2) + "\n");
      ctx.open({ kind: "workflow", path: rel });
      return {
        ok: true,
        title: `Saved workflow ${name}: ${nodes.length} nodes, ${edges.length} connections`,
        content: `Saved ${rel} and opened it on the canvas. Now call run_workflow to prove it works${app ? ", then open_app to show the user the app" : ""}.`
      };
    }
  },
  {
    spec: fn("run_workflow", "Run a saved workflow against the real Gateways and report every node's result or error.", { name: str("Workflow name") }, ["name"]),
    async run(a, ctx) {
      const p = need(ctx);
      const rel = `workflows/${slug(String(a.name))}.polymuse.json`;
      const parsed = parseWorkflowDocument(JSON.parse(await p.read(rel)));
      if (!parsed.ok) throw new Error(`${rel} is not a valid workflow: ${parsed.issues[0]}`);
      const doc = parsed.document;
      const endpoints: Record<string, string> = {};
      for (const s of doc.services) {
        const m = s.id.startsWith("mod:") ? s.id.slice(4) : null;
        if (!m) continue;
        const st = await settle(ctx, m, 120_000);
        if (st.status !== "running") throw new Error(`Module ${m} is ${st.status}; fix it with check_module first. ${st.error ?? ""}`);
        endpoints[s.id] = st.mcpUrl;
      }
      const errors: string[] = [];
      const run = await runHeadless(doc, {
        baseDir: p.root,
        endpoints,
        onEvent: (e) => {
          if (e.type === "log" && e.level === "error") errors.push(e.message);
        }
      });
      const lines = doc.nodes.map((n) => {
        const r = run.results.find((x) => x.nodeId === n.id);
        const label = n.label ?? n.id;
        if (!r) return `${label}: not run`;
        if (r.status === "success") return `${label}: ${clip(forModel(r.output), 300)}`;
        return `${label}: ${r.status}${r.error ? ` (${r.error.message})` : ""}`;
      });
      const ok = run.status === "success";
      return {
        ok,
        title: `Ran ${doc.name}: ${ok ? "succeeded" : run.status}`,
        content: `Run ${run.status}.\n${lines.join("\n")}${errors.length ? `\nErrors:\n${errors.slice(0, 10).join("\n")}` : ""}`,
        detail: lines.join("\n")
      };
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

TOOLS.push(...(APP_TOOLS as ToolDef[]));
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

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = TOOLS.find((t) => t.spec.function.name === name);
  if (!tool) return { ok: false, title: `Unknown tool ${name}`, content: `There is no tool called ${name}.` };
  let args: Args;
  try {
    args = rawArgs.trim() ? (JSON.parse(rawArgs) as Args) : {};
  } catch {
    return { ok: false, title: `${name}: invalid arguments`, content: "The arguments were not valid JSON (possibly cut off). Send the call again with complete JSON." };
  }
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
