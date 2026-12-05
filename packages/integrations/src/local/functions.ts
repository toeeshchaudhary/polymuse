import {
  PolymuseError,
  SKIP_CODE,
  functionId,
  getPath,
  type FunctionDefinition,
  type FunctionParameter,
  type NodeRole,
  type TypeDescriptor,
  type WorkflowValue
} from "@polymuse/core";

// Native Polymuse nodes (PRD §14.3). They glue graphs together; they never replace the
// Graftcode-powered nodes that carry the cross-language work.

export const NATIVE_SERVICE_ID = "polymuse.native";

import type { SystemBridge, SystemOp } from "./system";

/** What a built-in block gets besides its inputs. */
export interface LocalContext {
  runId: string;
  nodeId: string;
  signal?: AbortSignal;
  system: SystemBridge;
}

type Impl = (inputs: Record<string, WorkflowValue>, ctx: LocalContext) => WorkflowValue | Promise<WorkflowValue>;

interface NativeSpec {
  name: string;
  displayName: string;
  description: string;
  role: NodeRole;
  category?: string;
  params: FunctionParameter[];
  output: TypeDescriptor;
  renderer?: FunctionDefinition["renderer"];
  /** Changes something outside the graph (writes data, calls out): never retried, never cached. */
  effects?: boolean;
  acceptsSkipped?: boolean;
  impl: Impl;
}

const unknownT: TypeDescriptor = { type: "unknown" };
const p = (name: string, type: TypeDescriptor, required = true, extra: Partial<FunctionParameter> = {}): FunctionParameter => ({
  name,
  type,
  required,
  ...extra
});

export function parseCsv(text: string): WorkflowValue {
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => splitCsvLine(l));
  if (!rows.length) return [];
  const toVal = (s: string): WorkflowValue => (s !== "" && !Number.isNaN(Number(s)) ? Number(s) : s);
  // Single column of numbers → number[]
  if (rows.every((r) => r.length === 1)) {
    const vals = rows.map((r) => toVal(r[0]));
    return typeof vals[0] === "string" && vals.slice(1).every((v) => typeof v === "number") ? vals.slice(1) : vals;
  }
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, toVal(r[i] ?? "")])));
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const SPECS: NativeSpec[] = [
  {
    name: "number_input",
    displayName: "Number",
    description: "A numeric constant.",
    role: "input",
    params: [p("value", { type: "number" }, true, { defaultValue: 0 })],
    output: { type: "number" },
    impl: (i) => i.value
  },
  {
    name: "text_input",
    displayName: "Text",
    description: "A text constant.",
    role: "input",
    params: [p("value", { type: "string" }, true, { defaultValue: "" })],
    output: { type: "string" },
    impl: (i) => i.value
  },
  {
    name: "array_input",
    displayName: "Number Array",
    description: "An array of numbers.",
    role: "input",
    params: [p("value", { type: "array", items: { type: "number" } }, true, { defaultValue: [] })],
    output: { type: "array", items: { type: "number" } },
    impl: (i) => i.value
  },
  {
    name: "json_input",
    displayName: "JSON",
    description: "Any structured JSON value.",
    role: "input",
    params: [p("value", unknownT, true, { defaultValue: {} })],
    output: unknownT,
    impl: (i) => i.value
  },
  {
    name: "csv_input",
    displayName: "CSV",
    description: "Parse CSV text. A single numeric column becomes number[]; otherwise rows become objects keyed by header.",
    role: "input",
    params: [p("text", { type: "string" }, true, { defaultValue: "" })],
    output: unknownT,
    impl: (i) => parseCsv(String(i.text))
  },
  {
    name: "array_length",
    displayName: "Array Length",
    description: "Number of items in an array.",
    role: "utility",
    params: [p("array", { type: "array", items: unknownT })],
    output: { type: "integer" },
    impl: (i) => (i.array as WorkflowValue[]).length
  },
  {
    name: "extract_property",
    displayName: "Extract Property",
    description: "Select a nested field, e.g. stats.mean or items.0. Set fallback (even to null) to get it instead of an error when the field is missing.",
    role: "utility",
    params: [p("value", unknownT), p("path", { type: "string" }, true, { defaultValue: "" }), p("fallback", unknownT, false)],
    output: unknownT,
    impl: (i) => {
      const path = String(i.path).split(".").filter(Boolean);
      const v = getPath(i.value, path);
      if (v !== undefined) return v;
      if (i.fallback !== undefined) return i.fallback;
      throw new PolymuseError("PROPERTY_NOT_FOUND", `Path "${i.path}" not found`);
    }
  },
  {
    name: "merge",
    displayName: "Merge",
    description: "Objects are merged, arrays concatenated; anything else becomes [a, b].",
    role: "utility",
    params: [p("a", unknownT), p("b", unknownT)],
    output: unknownT,
    impl: ({ a, b }) => {
      if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
      if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) return { ...a, ...b };
      return [a, b];
    }
  },
  {
    name: "to_number",
    displayName: "To Number",
    description: "Explicit conversion to number.",
    role: "utility",
    params: [p("value", unknownT)],
    output: { type: "number" },
    impl: ({ value }) => {
      const n = Number(value);
      if (Number.isNaN(n)) throw new PolymuseError("CONVERSION_FAILED", `Cannot convert ${JSON.stringify(value)} to a number`);
      return n;
    }
  },
  {
    name: "to_string",
    displayName: "To Text",
    description: "Explicit conversion to text (objects are JSON-serialised).",
    role: "utility",
    params: [p("value", unknownT)],
    output: { type: "string" },
    impl: ({ value }) => (typeof value === "string" ? value : JSON.stringify(value))
  },
  {
    name: "json_output",
    displayName: "JSON Viewer",
    description: "Inspect any value.",
    role: "output",
    renderer: "json",
    params: [p("value", unknownT)],
    output: unknownT,
    impl: (i) => i.value
  },
  {
    name: "text_output",
    displayName: "Text Output",
    description: "Render text.",
    role: "output",
    renderer: "text",
    params: [p("value", unknownT)],
    output: unknownT,
    impl: (i) => i.value
  },
  {
    name: "chart_output",
    displayName: "Chart",
    description: "Plot a number array. Optional highlight array marks matching values.",
    role: "output",
    renderer: "chart",
    params: [p("value", { type: "array", items: { type: "number" } }), p("highlight", { type: "array", items: { type: "number" } }, false)],
    output: unknownT,
    impl: (i) => ({ series: i.value, highlight: i.highlight ?? [] })
  },
  {
    name: "visual_output",
    displayName: "Visualize",
    description: "Show any value the best way, like a notebook cell: images and plots, charts with labels, tables, or JSON. Switch views on the node.",
    role: "output",
    renderer: "visual",
    params: [p("value", unknownT)],
    output: unknownT,
    impl: (i) => i.value
  },
  {
    name: "table_output",
    displayName: "Table",
    description: "Render an array of rows (objects or values).",
    role: "output",
    renderer: "table",
    params: [p("value", { type: "array", items: unknownT })],
    output: unknownT,
    impl: (i) => i.value
  }
];


// ---- Triggers: what starts a workflow besides the Run button --------------------------------

const objectT: TypeDescriptor = { type: "object" };
const rowsT: TypeDescriptor = { type: "array", items: objectT };
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const sys = (op: SystemOp, pick: (i: Record<string, WorkflowValue>) => Record<string, WorkflowValue> = (i) => i): Impl => (i, ctx) =>
  ctx.system.call(op, pick(i), { runId: ctx.runId, nodeId: ctx.nodeId, signal: ctx.signal });
const truthy = (v: WorkflowValue | undefined) =>
  !(v === undefined || v === null || v === false || v === 0 || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "string" && /^(false|no|0)$/i.test(v.trim())));
const skipBranch = (why: string): never => {
  throw new PolymuseError(SKIP_CODE, why);
};
const asObject = (v: WorkflowValue | undefined, what: string): Record<string, WorkflowValue> => {
  if (v === undefined || v === null || v === "") return {};
  if (typeof v === "object" && !Array.isArray(v)) return v as Record<string, WorkflowValue>;
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      /* fall through */
    }
  }
  throw new PolymuseError("INVALID_INPUT", `${what} must be an object like {"name": "Ada"}`);
};

/** The runner marks triggers that didn't start this run, so their branches skip. */
const isInactive = (v: WorkflowValue | undefined) => !!v && typeof v === "object" && !Array.isArray(v) && (v as Record<string, WorkflowValue>).inactive === true;

/** "30s", "5m", "2h", "1d" → milliseconds (at least 10 s). */
export function parseEvery(every: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|sec|m|min|h|hr|d|day)s?\s*$/i.exec(every);
  if (!m) throw new PolymuseError("INVALID_INPUT", `"${every}" is not an interval. Use e.g. 30s, 5m, 2h or 1d.`);
  const unit = m[2].toLowerCase()[0];
  const ms = Number(m[1]) * (unit === "s" ? 1000 : unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000);
  return Math.max(ms, 10_000);
}

const MORE_SPECS: NativeSpec[] = [
  {
    name: "http_trigger",
    displayName: "HTTP route",
    description:
      "Starts the workflow when the app (or anyone calling the API) hits this route, e.g. POST /api/orders or GET /api/orders/:id. Gives { method, path, params, query, body, headers }. When you press Run on the canvas it uses the sample body.",
    role: "input",
    category: "Triggers",
    params: [
      p("method", { type: "string" }, true, { defaultValue: "POST", options: METHODS }),
      p("path", { type: "string" }, true, { defaultValue: "/api/hello" }),
      p("sample", unknownT, false, { defaultValue: {}, description: "Body used when you run it on the canvas" }),
      p("request", unknownT, false, { hidden: true })
    ],
    output: objectT,
    impl: (i) => {
      if (isInactive(i.request)) return skipBranch("Another trigger started this run");
      if (i.request && typeof i.request === "object") return i.request;
      const path = String(i.path ?? "/");
      return { method: String(i.method ?? "POST").toUpperCase(), path, params: {}, query: {}, headers: {}, body: i.sample ?? {} };
    }
  },
  {
    name: "schedule_trigger",
    displayName: "Schedule",
    description: "Starts the workflow on a timer while Polymuse, `polymuse serve` or a deploy is running, e.g. every 5m or 1d. Gives { firedAt }.",
    role: "input",
    category: "Triggers",
    params: [
      p("every", { type: "string" }, true, { defaultValue: "1h", description: "30s, 5m, 2h, 1d" }),
      p("enabled", { type: "boolean" }, false, { defaultValue: true }),
      p("event", unknownT, false, { hidden: true })
    ],
    output: objectT,
    impl: (i) => {
      parseEvery(String(i.every ?? "1h"));
      if (isInactive(i.event)) return skipBranch("Another trigger started this run");
      return i.event && typeof i.event === "object" ? i.event : { firedAt: new Date().toISOString(), manual: true };
    }
  },
  {
    name: "boolean_input",
    displayName: "Yes / No",
    description: "A true/false switch.",
    role: "input",
    params: [p("value", { type: "boolean" }, true, { defaultValue: false })],
    output: { type: "boolean" },
    impl: (i) => Boolean(i.value)
  },
  {
    name: "http_response",
    displayName: "HTTP response",
    description: "What an HTTP route sends back: a body (any value, sent as JSON), a status code and optional headers. Put one at the end of each branch of a route workflow.",
    role: "output",
    category: "Triggers",
    renderer: "json",
    params: [p("body", unknownT, false), p("status", { type: "integer" }, false, { defaultValue: 200 }), p("headers", unknownT, false)],
    output: objectT,
    impl: (i) => {
      const status = Number(i.status ?? 200);
      if (!Number.isInteger(status) || status < 100 || status > 599) throw new PolymuseError("INVALID_INPUT", `status must be an HTTP status code, not ${i.status}`);
      return { status, headers: asObject(i.headers, "headers"), body: i.body ?? null };
    }
  },

  // ---- Logic -------------------------------------------------------------------------------
  {
    name: "if",
    displayName: "If",
    description: "Lets the value through when the condition is true; otherwise this branch stops here (blocks after it are skipped, not failed). Pair with If not for an else branch.",
    role: "utility",
    category: "Logic",
    params: [p("condition", unknownT), p("value", unknownT, false)],
    output: unknownT,
    impl: (i) => (truthy(i.condition) ? (i.value ?? i.condition) : skipBranch("Condition was false"))
  },
  {
    name: "if_not",
    displayName: "If not",
    description: "The else branch: lets the value through when the condition is false.",
    role: "utility",
    category: "Logic",
    params: [p("condition", unknownT), p("value", unknownT, false)],
    output: unknownT,
    impl: (i) => (!truthy(i.condition) ? (i.value ?? i.condition) : skipBranch("Condition was true"))
  },
  {
    name: "compare",
    displayName: "Compare",
    description: "Compares two values: equals, not equals, >, >=, <, <=, contains, is empty, exists.",
    role: "utility",
    category: "Logic",
    params: [
      p("a", unknownT),
      p("op", { type: "string" }, true, { defaultValue: "equals", options: ["equals", "not equals", ">", ">=", "<", "<=", "contains", "is empty", "exists"] }),
      p("b", unknownT, false)
    ],
    output: { type: "boolean" },
    impl: ({ a, op, b }) => {
      const num = (v: WorkflowValue | undefined) => (typeof v === "number" ? v : Number(v));
      switch (String(op)) {
        case "equals":
          return JSON.stringify(a) === JSON.stringify(b) || (a != null && b != null && String(a) === String(b));
        case "not equals":
          return !(JSON.stringify(a) === JSON.stringify(b) || (a != null && b != null && String(a) === String(b)));
        case ">":
          return num(a) > num(b);
        case ">=":
          return num(a) >= num(b);
        case "<":
          return num(a) < num(b);
        case "<=":
          return num(a) <= num(b);
        case "contains":
          return Array.isArray(a) ? a.some((x) => JSON.stringify(x) === JSON.stringify(b)) : String(a ?? "").includes(String(b ?? ""));
        case "is empty":
          return !truthy(a);
        case "exists":
          return a !== undefined && a !== null;
        default:
          throw new PolymuseError("INVALID_INPUT", `Unknown comparison "${op}"`);
      }
    }
  },
  {
    name: "first_of",
    displayName: "First of",
    description: "Joins branches: gives the first input that has a value (skipped branches count as empty).",
    role: "utility",
    category: "Logic",
    acceptsSkipped: true,
    params: [p("a", unknownT, false), p("b", unknownT, false), p("c", unknownT, false)],
    output: unknownT,
    impl: ({ a, b, c }) => {
      for (const v of [a, b, c]) if (v !== undefined && v !== null) return v;
      return skipBranch("No branch produced a value");
    }
  },
  {
    name: "template",
    displayName: "Template",
    description: 'Fills a text template from an object: "Hi {{name}}, you owe {{total}}". Nested fields work: {{order.id}}.',
    role: "utility",
    category: "Logic",
    params: [p("template", { type: "string" }, true, { defaultValue: "Hello {{name}}", multiline: true }), p("values", unknownT, false)],
    output: { type: "string" },
    impl: ({ template, values }) =>
      String(template ?? "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) => {
        const v = getPath(values, key.split("."));
        return v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      })
  },
  {
    name: "call_workflow",
    displayName: "Call workflow",
    description: "Runs another workflow of this project with the given inputs (keyed by its input names) and gives its outputs. A workflow with one output gives that value directly.",
    role: "utility",
    category: "Workflows",
    effects: true,
    params: [p("workflow", { type: "string" }), p("inputs", unknownT, false, { defaultValue: {} })],
    output: unknownT,
    impl: sys("workflow.call", (i) => ({ workflow: String(i.workflow ?? ""), inputs: asObject(i.inputs, "inputs") }))
  },
  {
    name: "for_each",
    displayName: "For each",
    description: "Runs another workflow once per item of a list and gives the list of results. The item goes into its input named by `as` (default item); `inputs` are passed to every run.",
    role: "utility",
    category: "Workflows",
    effects: true,
    params: [
      p("items", { type: "array", items: unknownT }),
      p("workflow", { type: "string" }),
      p("as", { type: "string" }, false, { defaultValue: "item" }),
      p("inputs", unknownT, false, { defaultValue: {} })
    ],
    output: { type: "array", items: unknownT },
    impl: sys("workflow.map", (i) => ({ items: i.items ?? [], workflow: String(i.workflow ?? ""), as: String(i.as ?? "item"), inputs: asObject(i.inputs, "inputs") }))
  },

  // ---- Data: the project database (SQLite; tables from db/schema.sql) ----------------------
  {
    name: "db_find",
    displayName: "Find rows",
    description: 'Reads rows from a table. where is an object of column = value, e.g. {"user_id": 3}; order like "created_at desc"; limit caps the count.',
    role: "utility",
    category: "Data",
    params: [
      p("table", { type: "string" }),
      p("where", unknownT, false, { defaultValue: {} }),
      p("order", { type: "string" }, false),
      p("limit", { type: "integer" }, false)
    ],
    output: rowsT,
    impl: sys("db.find", (i) => ({ table: String(i.table ?? ""), where: asObject(i.where, "where"), order: (i.order as string) ?? null, limit: (i.limit as number) ?? null }))
  },
  {
    name: "db_insert",
    displayName: "Insert row",
    description: 'Adds a row to a table, e.g. {"title": "Milk", "done": false}. Gives the stored row, including its new id.',
    role: "utility",
    category: "Data",
    effects: true,
    params: [p("table", { type: "string" }), p("row", unknownT)],
    output: objectT,
    impl: sys("db.insert", (i) => ({ table: String(i.table ?? ""), row: asObject(i.row, "row") }))
  },
  {
    name: "db_update",
    displayName: "Update rows",
    description: 'Changes rows that match where, e.g. where {"id": 4}, values {"done": true}. Gives { changes }.',
    role: "utility",
    category: "Data",
    effects: true,
    params: [p("table", { type: "string" }), p("where", unknownT), p("values", unknownT)],
    output: objectT,
    impl: sys("db.update", (i) => ({ table: String(i.table ?? ""), where: asObject(i.where, "where"), values: asObject(i.values, "values") }))
  },
  {
    name: "db_delete",
    displayName: "Delete rows",
    description: 'Deletes rows that match where, e.g. {"id": 4}. An empty where is refused. Gives { changes }.',
    role: "utility",
    category: "Data",
    effects: true,
    params: [p("table", { type: "string" }), p("where", unknownT)],
    output: objectT,
    impl: sys("db.delete", (i) => ({ table: String(i.table ?? ""), where: asObject(i.where, "where") }))
  },
  {
    name: "db_query",
    displayName: "SQL query",
    description: "Runs a SELECT (joins, sums, group by). params fill ? placeholders (one value or a list) or :name placeholders (an object), e.g. SELECT category, SUM(amount) AS total FROM expenses WHERE month = ? GROUP BY category. Gives the rows.",
    role: "utility",
    category: "Data",
    params: [p("sql", { type: "string" }, true, { multiline: true, defaultValue: "SELECT 1 AS ok" }), p("params", unknownT, false, { description: "One value, a list for ? placeholders, or an object for :name placeholders" })],
    output: rowsT,
    impl: sys("db.query", (i) => ({ sql: String(i.sql ?? ""), params: i.params ?? null }))
  },
  {
    name: "db_execute",
    displayName: "SQL statement",
    description: "Runs an INSERT, UPDATE or DELETE with ? placeholders. Gives { changes, lastId }.",
    role: "utility",
    category: "Data",
    effects: true,
    params: [p("sql", { type: "string" }, true, { multiline: true }), p("params", unknownT, false, { description: "One value, a list for ? placeholders, or an object for :name placeholders" })],
    output: objectT,
    impl: sys("db.execute", (i) => ({ sql: String(i.sql ?? ""), params: i.params ?? null }))
  },

  // ---- Web ---------------------------------------------------------------------------------
  {
    name: "http_request",
    displayName: "HTTP request",
    description: "Calls a web API. Gives { status, ok, headers, body } (JSON bodies are parsed). Put API keys in a Secret block and pass them in headers.",
    role: "utility",
    category: "Web",
    effects: true,
    params: [
      p("url", { type: "string" }),
      p("method", { type: "string" }, false, { defaultValue: "GET", options: METHODS }),
      p("headers", unknownT, false, { defaultValue: {} }),
      p("body", unknownT, false)
    ],
    output: objectT,
    impl: sys("http.request", (i) => ({ url: String(i.url ?? ""), method: String(i.method ?? "GET").toUpperCase(), headers: asObject(i.headers, "headers"), body: i.body ?? null }))
  },
  {
    name: "secret",
    displayName: "Secret",
    description: "Reads a secret by name from the project's .env file (or the environment), e.g. OPENAI_API_KEY. The value is hidden in results.",
    role: "input",
    category: "Web",
    params: [p("name", { type: "string" }, true, { defaultValue: "API_KEY" })],
    output: { type: "string" },
    impl: sys("secret.get", (i) => ({ name: String(i.name ?? "") }))
  }
];

const ALL_SPECS = [...SPECS, ...MORE_SPECS];

export const nativeFunctions: FunctionDefinition[] = ALL_SPECS.map((s) => ({
  id: functionId(NATIVE_SERVICE_ID, s.name),
  serviceId: NATIVE_SERVICE_ID,
  remoteName: s.name,
  displayName: s.displayName,
  description: s.description,
  language: "native",
  invocation: "local",
  parameters: s.params,
  output: s.output,
  isReadOnly: !s.effects,
  isIdempotent: !s.effects,
  role: s.role,
  category: s.category,
  acceptsSkipped: s.acceptsSkipped,
  renderer: s.renderer
}));

export const nativeImpls: Record<string, Impl> = Object.fromEntries(ALL_SPECS.map((s) => [s.name, s.impl]));

/** Blocks whose results must not be shown (secret values). */
export const SECRET_BLOCKS = new Set(["secret"]);

export const nativeId = (name: string) => functionId(NATIVE_SERVICE_ID, name);
