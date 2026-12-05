/**
 * The project "system" behind the built-in blocks that reach outside a graph:
 *
 * - Database: one SQLite file per project (.polymuse/data/app.db, never committed; DATA_DIR on a deploy). Tables come
 *   from db/schema.sql, applied statement by statement whenever the file changes, so adding a
 *   table or an `ALTER TABLE … ADD COLUMN` line is the whole migration story.
 * - Secrets: the project's .env file, then the environment the owner allows.
 * - HTTP: outbound requests with a timeout; JSON bodies parsed.
 * - Workflows: calling another workflow, or one per item of a list, through the runner.
 *
 * Node-only (node:sqlite). The desktop renderer reaches it over IPC; `polymuse serve` and the
 * deploy server use it directly.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { WorkflowValue } from "@polymuse/core";
import type { SystemBridge, SystemCallContext, SystemOp } from "@polymuse/integrations";

export const SCHEMA_FILE = "db/schema.sql";
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ORDER = /^\s*[A-Za-z_][A-Za-z0-9_]*(\s+(asc|desc))?(\s*,\s*[A-Za-z_][A-Za-z0-9_]*(\s+(asc|desc))?)*\s*$/i;
const MAX_DEPTH = 8;
const MAX_BODY = 5_000_000;

export interface ProjectSystemOptions {
  root: string;
  /** Where app.db lives. Default <root>/.polymuse/data (ignored by git and by the file watcher). */
  dataDir?: string;
  /** Environment secrets may come from after .env (desktop: the user's env; deploy: the deployment's env). */
  env?: () => Record<string, string | undefined>;
  /** Run another workflow of the project; gives its outputs. Set by the runner. */
  runWorkflow?: (name: string, inputs: Record<string, WorkflowValue>, depth: number, signal?: AbortSignal) => Promise<WorkflowValue>;
  /** Outbound request timeout. Default 30 s. */
  httpTimeoutMs?: number;
}

class SystemError extends Error {}

type SqlParam = string | number | null;
/** One value → [value]; a list → positional ? parameters; an object → named :name parameters. */
function sqlParams(p: WorkflowValue | undefined): SqlParam[] | [Record<string, SqlParam>] {
  if (p === undefined || p === null) return [];
  if (Array.isArray(p)) return p.map(toSql);
  if (typeof p === "object") return [Object.fromEntries(Object.entries(p).map(([k, v]) => [k, toSql(v)]))];
  return [toSql(p)];
}

/** SQLite accepts null, numbers, strings and bytes: store booleans as 1/0 and structures as JSON. */
function toSql(v: WorkflowValue | undefined): string | number | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number" || typeof v === "string") return v;
  return JSON.stringify(v);
}

/** Back to workflow values: bigints become numbers, JSON text that was stored as such comes back as data. */
function fromSql(v: unknown): WorkflowValue {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") return Number(v);
  if (v instanceof Uint8Array) return Buffer.from(v).toString("base64");
  if (typeof v === "string") {
    const t = v.trim();
    if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
      try {
        return JSON.parse(t) as WorkflowValue;
      } catch {
        return v;
      }
    }
    return v;
  }
  return v as WorkflowValue;
}

const row = (r: unknown): WorkflowValue => Object.fromEntries(Object.entries(r as Record<string, unknown>).map(([k, v]) => [k, fromSql(v)]));

function ident(name: unknown, what: string): string {
  const s = String(name ?? "");
  if (!IDENT.test(s)) throw new SystemError(`${what} "${s}" is not a valid name (letters, digits and _ only).`);
  return s;
}

function whereClause(where: Record<string, WorkflowValue>): { sql: string; params: (string | number | null)[] } {
  const parts: string[] = [];
  const params: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(where)) {
    const col = ident(k, "Column");
    if (v === null) parts.push(`"${col}" IS NULL`);
    else if (Array.isArray(v)) {
      if (!v.length) parts.push("0");
      else {
        parts.push(`"${col}" IN (${v.map(() => "?").join(", ")})`);
        params.push(...v.map(toSql));
      }
    } else {
      parts.push(`"${col}" = ?`);
      params.push(toSql(v));
    }
  }
  return { sql: parts.length ? ` WHERE ${parts.join(" AND ")}` : "", params };
}

/** Split SQL into statements on semicolons outside quotes and comments. */
export function splitSql(sql: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      cur += "\n";
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end < 0 ? sql.length : end + 1;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") quote = c;
    if (c === ";") {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Read KEY=VALUE lines (quotes optional, # comments). */
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v.replace(/\\n/g, "\n");
  }
  return out;
}

export class ProjectSystem {
  private db: DatabaseSync | null = null;
  private schemaStamp = "";
  /** Secret values handed out, so run records can hide them wherever they travel. */
  readonly secretValues = new Set<string>();

  constructor(private opts: ProjectSystemOptions) {}

  get dataDir() {
    return this.opts.dataDir ?? path.join(this.opts.root, ".polymuse", "data");
  }

  /** The database file, for apps that open it themselves (POLYMUSE_DB). */
  get dbPath() {
    return path.join(this.dataDir, "app.db");
  }

  setRunner(run: ProjectSystemOptions["runWorkflow"]) {
    this.opts.runWorkflow = run;
  }

  /** The project database, opened on first use, with db/schema.sql applied if it changed. */
  database(): DatabaseSync {
    if (!this.db) {
      mkdirSync(this.dataDir, { recursive: true });
      // Local data stays out of git: .polymuse/ ignores itself.
      const own = path.join(this.opts.root, ".polymuse");
      if (!this.opts.dataDir && !existsSync(path.join(own, ".gitignore"))) writeFileSync(path.join(own, ".gitignore"), "*\n");
      this.db = new DatabaseSync(this.dbPath);
      this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
    }
    this.applySchema();
    return this.db;
  }

  /** Apply db/schema.sql when it changed. Re-running is safe: "already exists" and "duplicate column" are ignored. */
  applySchema(): string[] {
    const file = path.join(this.opts.root, SCHEMA_FILE);
    if (!existsSync(file) || !this.db) return [];
    const st = statSync(file);
    const stamp = `${st.mtimeMs}:${st.size}`;
    if (stamp === this.schemaStamp) return [];
    const problems: string[] = [];
    for (const stmt of splitSql(readFileSync(file, "utf8"))) {
      try {
        this.db.exec(stmt);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!/already exists|duplicate column/i.test(msg)) problems.push(`${stmt.split("\n")[0].slice(0, 80)}…: ${msg}`);
      }
    }
    if (problems.length) throw new SystemError(`db/schema.sql has errors:\n${problems.join("\n")}`);
    this.schemaStamp = stamp;
    return problems;
  }

  /** Tables and their columns, for Muse and the editor. */
  describe(): { table: string; columns: { name: string; type: string; pk: boolean }[]; rows: number }[] {
    const db = this.database();
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
    return tables.map(({ name }) => ({
      table: name,
      columns: (db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string; type: string; pk: number }[]).map((c) => ({ name: c.name, type: c.type, pk: !!c.pk })),
      rows: Number((db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }).n)
    }));
  }

  /** A read-only query (SELECT / WITH / PRAGMA / EXPLAIN only). */
  readQuery(sql: string, params: WorkflowValue[] = [], limit = 200): WorkflowValue[] {
    if (!/^\s*(select|with|pragma|explain)\b/i.test(sql) || splitSql(sql).length > 1) throw new SystemError("Only a single SELECT (or WITH/PRAGMA) query can be run here.");
    return (this.database().prepare(sql).all(...params.map(toSql)) as unknown[]).slice(0, limit).map(row);
  }

  secret(name: string): string {
    const key = String(name ?? "").trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)) throw new SystemError(`"${key}" is not a valid secret name.`);
    const file = path.join(this.opts.root, ".env");
    const fromFile = existsSync(file) ? parseDotEnv(readFileSync(file, "utf8"))[key] : undefined;
    const v = fromFile ?? this.opts.env?.()[key];
    if (v === undefined || v === "") throw new SystemError(`The secret ${key} isn't set. Add a line ${key}=… to the project's .env file${this.opts.env ? " (or set it in the environment)" : ""}.`);
    if (v.length >= 4) this.secretValues.add(v);
    return v;
  }

  /** A bridge for one run. depth counts nested workflow calls so a loop can't recurse forever. */
  bridge(depth = 0): SystemBridge {
    return { call: (op, args, ctx) => this.call(op, args, ctx, depth) };
  }

  private async call(op: SystemOp, a: Record<string, WorkflowValue>, ctx: SystemCallContext, depth: number): Promise<WorkflowValue> {
    switch (op) {
      case "db.query": {
        const sql = String(a.sql ?? "");
        if (!/^\s*(select|with|pragma|explain)\b/i.test(sql)) throw new SystemError("SQL query runs SELECT statements. Use SQL statement for INSERT, UPDATE or DELETE.");
        return (this.database().prepare(sql).all(...(sqlParams(a.params) as SqlParam[])) as unknown[]).map(row);
      }
      case "db.execute": {
        const r = this.database().prepare(String(a.sql ?? "")).run(...(sqlParams(a.params) as SqlParam[]));
        return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) };
      }
      case "db.insert": {
        const table = ident(a.table, "Table");
        const data = a.row as Record<string, WorkflowValue>;
        const cols = Object.keys(data).map((c) => ident(c, "Column"));
        const db = this.database();
        const r = cols.length
          ? db.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => toSql(data[c])))
          : db.prepare(`INSERT INTO "${table}" DEFAULT VALUES`).run();
        return row(db.prepare(`SELECT * FROM "${table}" WHERE rowid = ?`).get(r.lastInsertRowid) ?? {});
      }
      case "db.find": {
        const table = ident(a.table, "Table");
        const w = whereClause((a.where as Record<string, WorkflowValue>) ?? {});
        if (a.order && !ORDER.test(String(a.order))) throw new SystemError(`order "${a.order}" should look like "created_at desc" or "name, id desc".`);
        const limit = a.limit === null || a.limit === undefined ? "" : ` LIMIT ${Math.max(0, Math.floor(Number(a.limit)))}`;
        const sql = `SELECT * FROM "${table}"${w.sql}${a.order ? ` ORDER BY ${a.order}` : ""}${limit}`;
        return (this.database().prepare(sql).all(...w.params) as unknown[]).map(row);
      }
      case "db.update": {
        const table = ident(a.table, "Table");
        const where = (a.where as Record<string, WorkflowValue>) ?? {};
        if (!Object.keys(where).length) throw new SystemError("Update rows needs a where, e.g. {\"id\": 3}. To change every row use SQL statement.");
        const values = (a.values as Record<string, WorkflowValue>) ?? {};
        const cols = Object.keys(values).map((c) => ident(c, "Column"));
        if (!cols.length) throw new SystemError("Update rows needs values to set.");
        const w = whereClause(where);
        const r = this.database()
          .prepare(`UPDATE "${table}" SET ${cols.map((c) => `"${c}" = ?`).join(", ")}${w.sql}`)
          .run(...cols.map((c) => toSql(values[c])), ...w.params);
        return { changes: Number(r.changes) };
      }
      case "db.delete": {
        const table = ident(a.table, "Table");
        const where = (a.where as Record<string, WorkflowValue>) ?? {};
        if (!Object.keys(where).length) throw new SystemError("Delete rows needs a where, e.g. {\"id\": 3}. To empty a table use SQL statement.");
        const w = whereClause(where);
        const r = this.database().prepare(`DELETE FROM "${table}"${w.sql}`).run(...w.params);
        return { changes: Number(r.changes) };
      }
      case "secret.get":
        return this.secret(String(a.name ?? ""));
      case "http.request":
        return this.http(a, ctx.signal);
      case "workflow.call": {
        const run = this.runner(depth);
        return run(String(a.workflow ?? ""), (a.inputs as Record<string, WorkflowValue>) ?? {}, depth + 1, ctx.signal);
      }
      case "workflow.map": {
        const run = this.runner(depth);
        const items = a.items;
        if (!Array.isArray(items)) throw new SystemError("For each needs a list of items.");
        if (items.length > 1000) throw new SystemError(`For each runs at most 1000 items (got ${items.length}).`);
        const as = String(a.as ?? "item");
        const out: WorkflowValue[] = [];
        for (const item of items) {
          if (ctx.signal?.aborted) throw new SystemError("Run cancelled");
          out.push(await run(String(a.workflow ?? ""), { ...((a.inputs as Record<string, WorkflowValue>) ?? {}), [as]: item }, depth + 1, ctx.signal));
        }
        return out;
      }
    }
  }

  private runner(depth: number) {
    const run = this.opts.runWorkflow;
    if (!run) throw new SystemError("Calling workflows isn't available here.");
    if (depth >= MAX_DEPTH) throw new SystemError(`Workflows call each other more than ${MAX_DEPTH} levels deep. Is one calling itself?`);
    return run;
  }

  private async http(a: Record<string, WorkflowValue>, signal?: AbortSignal): Promise<WorkflowValue> {
    const url = String(a.url ?? "");
    if (!/^https?:\/\//i.test(url)) throw new SystemError(`"${url}" is not a web address (it must start with http:// or https://).`);
    const method = String(a.method ?? "GET").toUpperCase();
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((a.headers as Record<string, WorkflowValue>) ?? {})) if (v !== null && v !== undefined) headers[k] = String(v);
    let body: string | undefined;
    if (a.body !== null && a.body !== undefined && method !== "GET") {
      if (typeof a.body === "string") body = a.body;
      else {
        body = JSON.stringify(a.body);
        if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) headers["content-type"] = "application/json";
      }
    }
    const timeout = AbortSignal.timeout(this.opts.httpTimeoutMs ?? 30_000);
    let res: Response;
    try {
      res = await fetch(url, { method, headers, body, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    } catch (e) {
      const why = e instanceof Error ? (e.name === "TimeoutError" ? "timed out" : (e.cause as Error)?.message ?? e.message) : String(e);
      throw new SystemError(`${method} ${url} failed: ${why}`);
    }
    const text = await res.text();
    if (text.length > MAX_BODY) throw new SystemError(`${url} returned more than 5 MB.`);
    let parsed: WorkflowValue = text;
    if (/json/i.test(res.headers.get("content-type") ?? "") || /^\s*[[{]/.test(text)) {
      try {
        parsed = JSON.parse(text) as WorkflowValue;
      } catch {
        /* keep text */
      }
    }
    return { status: res.status, ok: res.ok, headers: Object.fromEntries(res.headers.entries()), body: parsed };
  }

  close() {
    try {
      this.db?.close();
    } catch {
      /* already closed */
    }
    this.db = null;
    this.schemaStamp = "";
  }
}
