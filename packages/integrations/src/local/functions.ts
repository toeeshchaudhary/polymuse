import {
  PolymuseError,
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

type Impl = (inputs: Record<string, WorkflowValue>) => WorkflowValue;

interface NativeSpec {
  name: string;
  displayName: string;
  description: string;
  role: NodeRole;
  params: FunctionParameter[];
  output: TypeDescriptor;
  renderer?: FunctionDefinition["renderer"];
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
    description: "Select a nested field, e.g. stats.mean or items.0",
    role: "utility",
    params: [p("value", unknownT), p("path", { type: "string" }, true, { defaultValue: "" })],
    output: unknownT,
    impl: (i) => {
      const path = String(i.path).split(".").filter(Boolean);
      const v = getPath(i.value, path);
      if (v === undefined) throw new PolymuseError("PROPERTY_NOT_FOUND", `Path "${i.path}" not found`);
      return v;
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

export const nativeFunctions: FunctionDefinition[] = SPECS.map((s) => ({
  id: functionId(NATIVE_SERVICE_ID, s.name),
  serviceId: NATIVE_SERVICE_ID,
  remoteName: s.name,
  displayName: s.displayName,
  description: s.description,
  language: "native",
  invocation: "local",
  parameters: s.params,
  output: s.output,
  isReadOnly: true,
  isIdempotent: true,
  role: s.role,
  renderer: s.renderer
}));

export const nativeImpls: Record<string, Impl> = Object.fromEntries(SPECS.map((s) => [s.name, s.impl]));

export const nativeId = (name: string) => functionId(NATIVE_SERVICE_ID, name);
