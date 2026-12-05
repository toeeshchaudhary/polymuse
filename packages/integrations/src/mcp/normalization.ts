import {
  PolymuseError,
  functionId,
  type FunctionDefinition,
  type FunctionParameter,
  type ServiceDefinition,
  type TypeDescriptor,
  type ValueType,
  type WorkflowValue
} from "@polymuse/core";

// Schema + result normalisation for MCP tools (PRD §13). Conservative: anything we
// don't fully understand becomes `unknown` (with the raw fragment kept) rather than
// a guessed type.

export interface McpToolLike {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; idempotentHint?: boolean; title?: string } & Record<string, unknown>;
}

export interface McpCallResultLike {
  content?: Array<{ type: string; text?: string; [k: string]: unknown }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  [k: string]: unknown;
}

const SIMPLE: Record<string, ValueType> = {
  string: "string",
  number: "number",
  integer: "integer",
  boolean: "boolean",
  array: "array",
  object: "object",
  null: "null"
};

export function jsonSchemaToType(schema: unknown): TypeDescriptor {
  if (!schema || typeof schema !== "object") return { type: "unknown" };
  const s = schema as Record<string, unknown>;

  // anyOf/oneOf: only the "T | null" shape is understood.
  const union = (s.anyOf ?? s.oneOf) as unknown[] | undefined;
  if (Array.isArray(union)) {
    const nonNull = union.filter((u) => !(u && typeof u === "object" && (u as Record<string, unknown>).type === "null"));
    if (nonNull.length === 1) return { ...jsonSchemaToType(nonNull[0]), nullable: nonNull.length < union.length || undefined };
    return { type: "unknown", raw: schema };
  }

  let t = s.type;
  let nullable: boolean | undefined;
  if (Array.isArray(t)) {
    const rest = t.filter((x) => x !== "null");
    nullable = rest.length < t.length || undefined;
    if (rest.length !== 1) return { type: "unknown", nullable, raw: schema };
    t = rest[0];
  }
  if (t === undefined && Array.isArray(s.enum)) {
    const kinds = new Set(s.enum.map((v) => typeof v));
    t = kinds.size === 1 ? [...kinds][0] : undefined;
  }
  if (typeof t !== "string" || !(t in SIMPLE)) return { type: "unknown", nullable, raw: schema };

  const out: TypeDescriptor = { type: SIMPLE[t] };
  if (nullable) out.nullable = true;
  if (out.type === "array") out.items = s.items ? jsonSchemaToType(s.items) : { type: "unknown" };
  if (out.type === "object" && s.properties && typeof s.properties === "object") {
    out.properties = Object.fromEntries(
      Object.entries(s.properties as Record<string, unknown>).map(([k, v]) => [k, jsonSchemaToType(v)])
    );
    if (Array.isArray(s.required)) out.requiredProperties = s.required as string[];
  }
  return out;
}

/** "calculate_average" / "Analytics.calculateRiskScore" → "Calculate Average" / "Calculate Risk Score" */
export function humanize(name: string): string {
  const tail = name.split(/[.:/]/).pop() ?? name;
  return tail
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function fingerprint(value: unknown): string {
  const str = JSON.stringify(value ?? null);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Servers wrap primitive returns in a single-key object: FastMCP uses { result: T },
 * Graftcode Gateway uses { value: T }.
 */
const WRAPPER_KEYS = ["result", "value"];

function unwrapResultSchema(schema: Record<string, unknown> | undefined): { type: TypeDescriptor; wrapped: boolean } {
  if (!schema) return { type: { type: "unknown" }, wrapped: false };
  const props = schema.properties as Record<string, unknown> | undefined;
  const keys = props ? Object.keys(props) : [];
  if (props && keys.length === 1 && WRAPPER_KEYS.includes(keys[0])) {
    return { type: jsonSchemaToType(props[keys[0]]), wrapped: true };
  }
  return { type: jsonSchemaToType(schema), wrapped: false };
}

const SCALAR_KINDS = new Set(["string", "integer", "number", "boolean", "null"]);

/**
 * True when a parameter's JSON schema only admits scalars (e.g. Graftcode Gateway 1.5's
 * `["string","integer","number"]` for untyped / collection parameters). Such a parameter
 * cannot carry an array or object natively, so structured values travel as JSON text.
 */
export function isScalarOnlySchema(type: TypeDescriptor): boolean {
  const raw = type.raw as Record<string, unknown> | undefined;
  const t = raw?.type;
  return Array.isArray(t) && t.length > 0 && t.every((k) => typeof k === "string" && SCALAR_KINDS.has(k));
}

/** Encode structured inputs as JSON text where the schema leaves no other choice. */
export function encodeToolArguments(
  def: FunctionDefinition,
  inputs: Record<string, WorkflowValue>
): Record<string, WorkflowValue> {
  const out: Record<string, WorkflowValue> = { ...inputs };
  for (const p of def.parameters) {
    const v = out[p.name];
    // Untyped slots and text parameters both receive collections as JSON text (gg's wire convention).
    if (v !== null && typeof v === "object" && (isScalarOnlySchema(p.type) || p.type.type === "string")) out[p.name] = JSON.stringify(v);
  }
  return out;
}

/**
 * The inverse: JSON-text arrays/objects coming back become values. This applies even to
 * `str`-annotated outputs, because that is how Graftcode-hosted code returns collections
 * (see docs/GRAFTCODE.md, "Wire convention"). Scalar-looking strings are never touched.
 */
function decodeJsonText(value: WorkflowValue, _def?: FunctionDefinition): WorkflowValue {
  if (typeof value !== "string") return value;
  const t = value.trim();
  if (!(t.startsWith("[") || t.startsWith("{"))) return value;
  try {
    return JSON.parse(t) as WorkflowValue;
  } catch {
    return value;
  }
}

export function toolToFunction(tool: McpToolLike, service: ServiceDefinition): FunctionDefinition {
  const input = (tool.inputSchema ?? {}) as Record<string, unknown>;
  const props = (input.properties ?? {}) as Record<string, Record<string, unknown>>;
  const required = new Set((input.required as string[] | undefined) ?? []);
  const parameters: FunctionParameter[] = Object.entries(props).map(([name, schema]) => ({
    name,
    displayName: (schema?.title as string | undefined) ?? undefined,
    description: (schema?.description as string | undefined) ?? undefined,
    type: jsonSchemaToType(schema),
    required: required.has(name),
    defaultValue: schema && "default" in schema ? (schema.default as WorkflowValue) : undefined
  }));
  const { type: output } = unwrapResultSchema(tool.outputSchema);
  return {
    id: functionId(service.id, tool.name),
    serviceId: service.id,
    remoteName: tool.name,
    displayName: tool.title ?? tool.annotations?.title ?? humanize(tool.name),
    // Tool descriptions are untrusted metadata (PRD §19.2): kept as plain text only.
    description: tool.description?.slice(0, 2000),
    language: service.language,
    invocation: "mcp",
    parameters,
    output,
    schemaFingerprint: fingerprint({ i: tool.inputSchema, o: tool.outputSchema }),
    isReadOnly: tool.annotations?.readOnlyHint,
    isIdempotent: tool.annotations?.idempotentHint,
    role: "function"
  };
}

function tryJson(text: string): { ok: true; value: WorkflowValue } | { ok: false } {
  const t = text.trim();
  if (!t) return { ok: false };
  // Only attempt values that look like JSON; plain words stay text.
  if (!/^[[{"\-0-9tfn]/.test(t)) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(t) as WorkflowValue };
  } catch {
    return { ok: false };
  }
}

/**
 * Turn a CallToolResult into a workflow value (PRD §13.4):
 * structured output first, then JSON text, then plain text. Tool errors throw.
 */
export function normalizeToolResult(result: McpCallResultLike, def?: FunctionDefinition): WorkflowValue {
  const texts = (result.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "");
  if (result.isError) {
    throw new PolymuseError("TOOL_ERROR", texts.join("\n") || "The tool reported an error", {
      content: texts
    });
  }
  if (result.structuredContent && typeof result.structuredContent === "object") {
    const sc = result.structuredContent as Record<string, WorkflowValue>;
    const keys = Object.keys(sc);
    if (keys.length === 1 && WRAPPER_KEYS.includes(keys[0]) && def?.output?.type !== "object") {
      return decodeJsonText(sc[keys[0]], def);
    }
    return sc;
  }
  const unsupported = (result.content ?? []).filter((c) => c.type !== "text");
  if (unsupported.length && !texts.length) {
    throw new PolymuseError(
      "UNSUPPORTED_CONTENT",
      `Tool returned ${unsupported.map((c) => c.type).join(", ")} content, which this version does not support`
    );
  }
  if (!texts.length) return null;
  const parsed = texts.map((t) => {
    const j = tryJson(t);
    // A string-typed output stays a string even if it happens to look like JSON.
    if (def?.output?.type === "string") return decodeJsonText(t, def);
    return j.ok ? decodeJsonText(j.value, def) : t;
  });
  return parsed.length === 1 ? parsed[0] : parsed;
}
