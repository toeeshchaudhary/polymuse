/**
 * Muse's workflow tools: build, read, edit and run workflows, list the built-in blocks, call
 * HTTP routes the workflows serve and look into the project database. Edits go through
 * workflow-spec.ts, so Muse changes a few nodes without rewriting (or re-laying out) the rest.
 */
import { readFileSync } from "node:fs";
import type { FunctionDefinition, WorkflowDocument, WorkflowValue } from "@polymuse/core";
import { parseWorkflowDocument } from "@polymuse/core";
import { McpConnection, nativeFunctions, toolToFunction } from "@polymuse/integrations";
import { breakingForApps, matchPath, type WorkflowContract } from "@polymuse/runtime";
import type { ToolSpec } from "./model";
import { applyChanges, buildEdge, buildNode, check, edgeToConnection, layout, nodeToSpec, type Catalog, type Change, type Connection, type NodeSpec } from "./workflow-spec";
import type { ToolContext, ToolOutcome } from "./tools";

type Args = Record<string, unknown>;
const str = (description: string) => ({ type: "string", description });
const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolSpec => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } }
});
const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);
const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "workflow";
const json = (v: unknown) => {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

const NODE_SPEC = {
  type: "object",
  description:
    'A node. kind: input (type number|text|list|json|csv|boolean, value), output (type visual|table|chart|text|json|response), function (function "module.fn"), block (block "db_insert", "if", "template", … see list_blocks), trigger (type http with method+path, or schedule with every). inputs = fixed values for inputs that aren\'t connected. key = the stable name apps use for an input/output (defaults to id).',
  properties: {
    id: str("Unique id: letters, digits, - or _, e.g. total"),
    kind: { type: "string", enum: ["input", "output", "function", "block", "trigger"] },
    label: str("Short human label shown on the canvas"),
    key: str("Stable name apps call this input/output by (default: id)"),
    type: str("input: number|text|list|json|csv|boolean · output: visual|table|chart|text|json|response · trigger: http|schedule"),
    value: { description: "For inputs: the value it holds" },
    function: str("For kind=function: module.function"),
    block: str("For kind=block: the block name, e.g. db_insert"),
    inputs: { type: "object", additionalProperties: true, description: 'Fixed values, e.g. {"table": "orders"} or {"status": 201}' },
    method: str("For http triggers: GET, POST, PUT, PATCH or DELETE"),
    path: str("For http triggers: e.g. /api/orders/:id"),
    sample: { description: "For http triggers: the request body used when run on the canvas" },
    every: str("For schedule triggers: 30s, 5m, 2h, 1d"),
    disabled: { type: "boolean" }
  },
  required: ["id", "kind"]
};
const CONNECTION = {
  type: "object",
  properties: { from: str('Source node id, optionally reaching into a field: "req.body.title"'), to: str('Target: "node.input", or just "node" for outputs and single-input blocks') },
  required: ["from", "to"]
};
const APP = {
  type: "object",
  description: "Optional: show the workflow as an app (a form of its inputs, a Run button, its outputs).",
  properties: {
    title: str("App title"),
    description: str("What to enter and what you get"),
    inputs: { type: "array", items: { type: "string" } },
    outputs: { type: "array", items: { type: "string" } },
    autoRun: { type: "boolean" }
  }
};

function need(ctx: ToolContext) {
  const p = ctx.project();
  if (!p) throw new Error("No project is open. Call create_project first.");
  return p;
}
function runtime(ctx: ToolContext) {
  const r = ctx.runtime();
  if (!r) throw new Error("No project is open.");
  return r;
}

/** Built-in blocks plus every function of every running module. */
async function catalog(ctx: ToolContext, problems: string[] = []): Promise<Catalog> {
  const cat: Catalog = new Map(nativeFunctions.map((d) => [d.id, d]));
  const p = need(ctx);
  for (const st of ctx.gateways()?.list() ?? []) {
    if (st.status !== "running") continue;
    try {
      const c = await McpConnection.connect(st.mcpUrl, { clientName: "polymuse-muse" });
      try {
        const now = new Date().toISOString();
        const svc = { id: `mod:${st.module}`, name: st.module, language: (p.module(st.module)?.language ?? "unknown") as never, integration: "mcp" as const, endpoint: st.mcpUrl, enabled: true, createdAt: now, updatedAt: now };
        for (const t of await c.listTools()) {
          const d: FunctionDefinition = toolToFunction(t as never, svc);
          cat.set(d.id, d);
        }
      } finally {
        await c.close().catch(() => {});
      }
    } catch (e) {
      problems.push(`Module ${st.module}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return cat;
}

function read(ctx: ToolContext, name: string): { rel: string; doc: WorkflowDocument } {
  const p = need(ctx);
  const rel = `workflows/${slug(name)}.polymuse.json`;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(p.resolve(rel), "utf8"));
  } catch {
    const names = ctx.runtime()?.runner.names() ?? [];
    throw new Error(`There's no workflow ${slug(name)}.${names.length ? ` Workflows: ${names.join(", ")}.` : ""}`);
  }
  const parsed = parseWorkflowDocument(raw);
  if (!parsed.ok) throw new Error(`${rel} is not a valid workflow: ${parsed.issues[0]}`);
  return { rel, doc: parsed.document };
}

/** Services a document's function nodes need. */
function servicesFor(doc: WorkflowDocument, ctx: ToolContext): WorkflowDocument["services"] {
  const p = need(ctx);
  const mods = [...new Set(doc.nodes.map((n) => /^mod:([^:]+)::/.exec(n.functionId)?.[1]).filter((m): m is string => !!m))];
  const now = new Date().toISOString();
  return mods.map((m) => doc.services.find((s) => s.id === `mod:${m}`) ?? { id: `mod:${m}`, name: m, language: (p.module(m)?.language ?? "unknown") as never, integration: "mcp" as const, endpoint: "http://127.0.0.1:0/mcp", enabled: true, createdAt: now, updatedAt: now });
}

function contractOf(ctx: ToolContext, name: string): WorkflowContract | null {
  try {
    return ctx.runtime()?.runner.contract(name) ?? null;
  } catch {
    return null;
  }
}

function describeContract(c: WorkflowContract | null): string {
  if (!c) return "";
  const parts = [
    c.inputs.length ? `inputs: ${c.inputs.map((i) => `${i.id} (${i.type})`).join(", ")}` : "",
    c.outputs.length ? `outputs: ${c.outputs.map((o) => o.id).join(", ")}` : "",
    c.routes.length ? `routes: ${c.routes.map((r) => `${r.method} ${r.path}`).join(", ")}` : "",
    c.schedules.length ? `schedules: ${c.schedules.map((s) => `every ${s.every}${s.enabled ? "" : " (off)"}`).join(", ")}` : ""
  ].filter(Boolean);
  return parts.length ? `Apps and the API see: ${parts.join(" · ")}.` : "";
}

/** Write a document, open it on the canvas and report what apps will notice. */
async function save(ctx: ToolContext, rel: string, name: string, doc: WorkflowDocument, before: WorkflowContract | null, verb: string): Promise<string> {
  const p = need(ctx);
  if (ctx.autonomy() === "ask" && !(await ctx.approve(`${verb} workflow ${rel}?`))) throw new Error("The user declined this write.");
  ctx.snapshot.record(p.resolve(rel));
  await p.write(rel, JSON.stringify(doc, null, 2) + "\n");
  ctx.open({ kind: "workflow", path: rel });
  const after = contractOf(ctx, name);
  const breaking = before && after ? breakingForApps(p.root, [before], [after]) : [];
  const conflicts = ctx.runtime()?.runner.routeConflicts() ?? [];
  return [describeContract(after), ...breaking.map((b) => `Breaks an app: ${b} Update the app's calls (the typed client in polymuse.gen.ts is regenerated, so the app's typecheck will point at them).`), ...conflicts.map((c) => `Route conflict: ${c}`)]
    .filter(Boolean)
    .join("\n");
}

function nodeLines(doc: WorkflowDocument, results: { nodeId: string; status: string; output?: unknown; error?: { message: string } }[]): string[] {
  return doc.nodes.map((n) => {
    const r = results.find((x) => x.nodeId === n.id);
    const name = `${n.id}${n.label ? ` (${n.label})` : ""}`;
    if (!r) return `${name}: not run`;
    if (r.status === "success") return `${name}: ${clip(json(r.output))}`;
    return `${name}: ${r.status}${r.error ? ` (${r.error.message})` : ""}`;
  });
}

export const WORKFLOW_TOOLS: { spec: ToolSpec; run(a: Args, ctx: ToolContext): Promise<ToolOutcome> }[] = [
  {
    spec: fn(
      "list_blocks",
      "The built-in blocks you can use in workflows (kind: block), grouped: Triggers (HTTP route, Schedule, HTTP response), Logic (If, If not, Compare, First of, Template), Data (database), Web (HTTP request, Secret), Workflows (Call workflow, For each), plus inputs, outputs and utilities. Shows each block's inputs.",
      { category: str("Optional: only this group, e.g. Data") },
      []
    ),
    async run(a) {
      const want = a.category ? String(a.category).toLowerCase() : null;
      const groups = new Map<string, string[]>();
      for (const d of nativeFunctions) {
        const g = d.category ?? (d.role === "input" ? "Inputs" : d.role === "output" ? "Outputs" : "Utility");
        if (want && g.toLowerCase() !== want) continue;
        const params = d.parameters
          .filter((p) => !p.hidden)
          .map((p) => `${p.name}${p.required && p.defaultValue === undefined ? "" : "?"}${p.options ? `=${p.options.join("|")}` : ""}`)
          .join(", ");
        groups.set(g, [...(groups.get(g) ?? []), `- ${d.remoteName} (${d.displayName}) [${params}]: ${d.description}`]);
      }
      const text = [...groups].map(([g, lines]) => `${g}:\n${lines.join("\n")}`).join("\n\n");
      return { ok: true, title: `Blocks${want ? `: ${a.category}` : ""}`, content: text || "No such group." };
    }
  },
  {
    spec: fn(
      "list_workflows",
      "Every workflow in the project: what it does, its inputs and outputs (by the names apps use), its HTTP routes and schedules, and how its last run went.",
      {},
      []
    ),
    async run(_a, ctx) {
      const rt = runtime(ctx);
      const lines = rt.runner.contracts().map((c) => {
        const last = rt.runner.recentRuns(c.name)[0];
        return `- ${c.name}: ${c.description || "(no description)"}\n  ${describeContract(c) || "no inputs or outputs"}${c.trivial ? "\n  (does no work yet: only inputs and outputs)" : ""}${last ? `\n  last run: ${last.status} (${last.trigger ?? last.source}, ${last.at})` : ""}`;
      });
      return { ok: true, title: `${lines.length} workflow${lines.length === 1 ? "" : "s"}`, content: lines.join("\n") || "No workflows yet." };
    }
  },
  {
    spec: fn(
      "get_workflow",
      "Read a workflow so you can change it: every node as a spec (the same shape edit_workflow and save_workflow take), every connection as {from, to}, its app screen, what apps see (inputs, outputs, routes) and the last run's result per node. Read before editing.",
      { name: str("Workflow name") },
      ["name"]
    ),
    async run(a, ctx) {
      const { doc } = read(ctx, String(a.name));
      const name = slug(String(a.name));
      const last = ctx.runtime()?.runner.recentRuns(name)[0];
      const body = {
        name,
        description: doc.description ?? "",
        nodes: doc.nodes.map(nodeToSpec),
        connections: doc.edges.map(edgeToConnection),
        ...(doc.app ? { app: doc.app } : {})
      };
      const lastRun = last ? `\nLast run (${last.trigger ?? last.source}, ${last.at}): ${last.status}\n${nodeLines(doc, last.results).join("\n")}` : "\nNot run outside the canvas yet.";
      return {
        ok: true,
        title: `Read ${name}: ${doc.nodes.length} nodes, ${doc.edges.length} connections`,
        content: `${JSON.stringify(body, null, 1)}\n${describeContract(contractOf(ctx, name))}${lastRun}`
      };
    }
  },
  {
    spec: fn(
      "save_workflow",
      "Create a workflow, or replace one completely, in workflows/<name>.polymuse.json and show it on the canvas. To change part of an existing workflow use edit_workflow instead (it keeps the user's layout). Nodes and connections use the shapes get_workflow returns. Nodes that keep their id keep their position.",
      {
        name: str("Workflow name, e.g. create-order"),
        description: str("One plain sentence saying what the workflow does"),
        nodes: { type: "array", items: NODE_SPEC },
        connections: { type: "array", items: CONNECTION },
        app: APP
      },
      ["name", "description", "nodes", "connections"]
    ),
    async run(a, ctx) {
      need(ctx);
      const name = slug(String(a.name));
      const rel = `workflows/${name}.polymuse.json`;
      const problems: string[] = [];
      const cat = await catalog(ctx, problems);
      let existing: WorkflowDocument | null = null;
      try {
        existing = read(ctx, name).doc;
      } catch {
        /* new */
      }
      const before = existing ? contractOf(ctx, name) : null;
      const specs = (Array.isArray(a.nodes) ? a.nodes : []) as NodeSpec[];
      if (!specs.length) throw new Error("A workflow needs at least one node.");
      const nodes = specs.map((s) => buildNode(s, cat, problems)).filter((n): n is NonNullable<typeof n> => !!n);
      const dup = nodes.map((n) => n.id).filter((id, i, all) => all.indexOf(id) !== i);
      if (dup.length) problems.push(`Repeated node ids: ${[...new Set(dup)].join(", ")}.`);
      const edges = ((Array.isArray(a.connections) ? a.connections : []) as Connection[]).map((c, i) => buildEdge(c, nodes, cat, problems, i + 1)).filter((e): e is NonNullable<typeof e> => !!e);
      // Keep the user's layout for nodes that survive.
      const placed = new Set<string>();
      for (const n of nodes) {
        const old = existing?.nodes.find((x) => x.id === n.id);
        if (old) {
          n.position = old.position;
          placed.add(n.id);
        }
      }
      layout(nodes, edges, placed, cat);
      const now = new Date().toISOString();
      const doc: WorkflowDocument = {
        schemaVersion: 1,
        id: existing?.id ?? `wf_${name.replace(/-/g, "_")}`,
        name,
        description: String(a.description ?? ""),
        ...(a.app && typeof a.app === "object" ? { app: a.app as WorkflowDocument["app"] } : {}),
        services: [],
        nodes,
        edges,
        viewport: existing?.viewport ?? { x: 40, y: 40, zoom: 0.8 },
        createdAt: existing?.createdAt ?? now,
        updatedAt: now
      };
      doc.services = servicesFor(doc, ctx);
      const { errors, warnings } = check(doc, cat);
      problems.push(...errors);
      if (problems.length) throw new Error(`The workflow was not saved:\n- ${[...new Set(problems)].join("\n- ")}`);
      const parsed = parseWorkflowDocument(doc);
      if (!parsed.ok) throw new Error(`The workflow was not saved: ${parsed.issues.join("; ")}`);
      const notes = await save(ctx, rel, name, doc, before, existing ? "Replace" : "Save");
      return {
        ok: true,
        title: `Saved workflow ${name}: ${nodes.length} nodes, ${edges.length} connections`,
        content: `Saved ${rel} and opened it on the canvas.${warnings.length ? `\nWarnings:\n- ${warnings.join("\n- ")}` : ""}\n${notes}\nNow prove it: run_workflow (or test_route for HTTP routes).`
      };
    }
  },
  {
    spec: fn(
      "edit_workflow",
      'Change part of an existing workflow and keep the rest (and the user\'s layout) as it is. changes is a list applied in order: {op:"add", node:{…spec}}, {op:"update", id, …fields to change; inputs are merged, null removes one}, {op:"remove", id}, {op:"rename", id, newId}, {op:"connect", from, to}, {op:"disconnect", to, from?}, {op:"describe", description}, {op:"app", app}. Call get_workflow first. Nothing is saved if any change is wrong.',
      {
        name: str("Workflow name"),
        changes: { type: "array", items: { type: "object", additionalProperties: true, properties: { op: { type: "string", enum: ["add", "update", "remove", "rename", "connect", "disconnect", "describe", "app"] } }, required: ["op"] } }
      },
      ["name", "changes"]
    ),
    async run(a, ctx) {
      const name = slug(String(a.name));
      const { rel, doc } = read(ctx, name);
      const changes = (Array.isArray(a.changes) ? a.changes : []) as Change[];
      if (!changes.length) throw new Error("Give at least one change.");
      const before = contractOf(ctx, name);
      const problems: string[] = [];
      const cat = await catalog(ctx, problems);
      const r = applyChanges(doc, changes, cat);
      problems.push(...r.problems);
      r.doc.services = servicesFor(r.doc, ctx);
      r.doc.updatedAt = new Date().toISOString();
      const { errors, warnings } = check(r.doc, cat);
      problems.push(...errors);
      if (problems.length) throw new Error(`Nothing was changed:\n- ${[...new Set(problems)].join("\n- ")}`);
      const parsed = parseWorkflowDocument(r.doc);
      if (!parsed.ok) throw new Error(`Nothing was changed: ${parsed.issues.join("; ")}`);
      const notes = await save(ctx, rel, name, r.doc, before, "Change");
      return {
        ok: true,
        title: `Edited ${name}: ${r.notes.join(", ")}`,
        content: `Changed ${rel}: ${r.notes.join("; ")}.${warnings.length ? `\nWarnings:\n- ${warnings.join("\n- ")}` : ""}\n${notes}\nRun it again to prove the change works.`
      };
    }
  },
  {
    spec: fn(
      "run_workflow",
      "Run a saved workflow for real (modules, database, HTTP, secrets) and report every node's result. inputs set input blocks by name. request simulates an HTTP call for workflows with an HTTP route trigger ({method, path, body, query}). Skipped means a branch wasn't taken, not a failure.",
      {
        name: str("Workflow name"),
        inputs: { type: "object", additionalProperties: true, description: "Optional input values by input name" },
        request: { type: "object", additionalProperties: true, description: "Optional: an HTTP request for the route trigger: {method, path, body, query}" }
      },
      ["name"]
    ),
    async run(a, ctx) {
      const rt = runtime(ctx);
      const name = slug(String(a.name));
      const { doc } = read(ctx, name);
      let trigger: { node: string; value: never; label: string } | undefined;
      if (a.request && typeof a.request === "object") {
        const req = a.request as { method?: string; path?: string; body?: unknown; query?: Record<string, string> };
        const t = doc.nodes.find((n) => n.functionId.endsWith("::http_trigger"));
        if (!t) throw new Error(`${name} has no HTTP route trigger; pass inputs instead.`);
        const path = String(req.path ?? t.parameters.path ?? "/");
        const pattern = String(t.parameters.path ?? "/");
        trigger = {
          node: t.id,
          value: { method: String(req.method ?? t.parameters.method ?? "POST").toUpperCase(), path, params: matchPath(pattern, path) ?? {}, query: req.query ?? {}, body: req.body ?? null, headers: {} } as never,
          label: `${req.method ?? t.parameters.method ?? "POST"} ${path}`
        };
      }
      const r = await rt.runner.run(name, (a.inputs as Record<string, unknown>) ?? {}, { source: "muse", trigger, signal: ctx.signal });
      const lines = nodeLines(doc, r.record.results);
      const response = r.response ? `\nHTTP response: ${r.response.status} ${clip(json(r.response.body), 600)}` : "";
      const ok = r.ok || (r.status === "partial" && !r.errors.length);
      return {
        ok,
        title: `Ran ${name}: ${ok ? "succeeded" : r.status}${r.response ? ` → ${r.response.status}` : ""}`,
        content: `Run ${r.status} in ${r.durationMs} ms.${response}\nOutputs: ${clip(json(r.outputs), 1500)}\n${lines.join("\n")}${r.errors.length ? `\nErrors:\n${r.errors.map((e) => `${e.node}: ${e.message}`).join("\n")}` : ""}`,
        detail: lines.join("\n")
      };
    }
  },
  {
    spec: fn(
      "test_route",
      "Call an HTTP route the project's workflows serve (HTTP route blocks), exactly as an app or a browser would, e.g. POST /api/orders with a body. Shows the status and body. Doesn't need an app.",
      { method: str("GET, POST, PUT, PATCH or DELETE"), path: str("e.g. /api/orders/3?sort=new"), body: { description: "JSON body" } },
      ["method", "path"]
    ),
    async run(a, ctx) {
      const rt = runtime(ctx);
      const url = new URL(String(a.path ?? "/"), "http://x");
      const r = await rt.runner.handleRoute({ method: String(a.method ?? "GET"), path: url.pathname, query: Object.fromEntries(url.searchParams), body: jsonBody(a.body), headers: { "content-type": "application/json" } });
      const body = clip(json(r.body), 4000);
      return { ok: r.status < 500, title: `${String(a.method).toUpperCase()} ${url.pathname} → ${r.status}`, content: `${r.status}\n${body}`, detail: body };
    }
  },
  {
    spec: fn(
      "query_database",
      "Look into the project database (the one the Data blocks use; tables come from db/schema.sql). With no sql: every table, its columns and row count. With sql: runs one read-only SELECT and shows up to 50 rows.",
      { sql: str("Optional SELECT query") },
      []
    ),
    async run(a, ctx) {
      const rt = runtime(ctx);
      if (!a.sql) {
        const tables = rt.system.describe();
        const text = tables.map((t) => `${t.table} (${t.rows} rows): ${t.columns.map((c) => `${c.name} ${c.type}${c.pk ? " pk" : ""}`).join(", ")}`).join("\n");
        return { ok: true, title: `Database: ${tables.length} table${tables.length === 1 ? "" : "s"}`, content: text || "No tables yet. Write db/schema.sql (CREATE TABLE IF NOT EXISTS …); it's applied automatically." };
      }
      const rows = rt.system.readQuery(String(a.sql), [], 50);
      return { ok: true, title: `Query → ${rows.length} row${rows.length === 1 ? "" : "s"}`, content: clip(JSON.stringify(rows, null, 1), 6000) };
    }
  }
];

/** A route body as an app would send it: JSON text sent by the model is the parsed value. */
function jsonBody(v: unknown): WorkflowValue {
  if (typeof v === "string" && /^\s*[[{]/.test(v)) {
    try {
      return JSON.parse(v) as WorkflowValue;
    } catch {
      /* plain text */
    }
  }
  return (v ?? null) as WorkflowValue;
}
