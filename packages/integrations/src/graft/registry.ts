import {
  functionId,
  type FunctionDefinition,
  type ServiceDefinition,
  type SupportedLanguage,
  type TypeDescriptor
} from "@polymuse/core";
import { humanize, jsonSchemaToType } from "../mcp/normalization";

// Generated-Graft configuration (PRD §10.4). A Graft is an installed, generated client
// package (from Graftcode Vision). Polymuse never generates or edits it: it only
// declares which exported class/methods to surface as nodes. Package names and import
// paths MUST be copied from Vision, not guessed.

export type GraftTypeSpec = string | Record<string, unknown>;

export interface GraftMethodSpec {
  /** Method name on the exported class, exactly as generated. */
  name: string;
  displayName?: string;
  description?: string;
  /** Positional parameters, in call order. */
  params: { name: string; type: GraftTypeSpec; required?: boolean; description?: string }[];
  returns?: GraftTypeSpec;
  idempotent?: boolean;
}

export interface GraftServiceConfig {
  /** Stable service id used in workflows, e.g. "svc-transforms-graft". */
  serviceId: string;
  name: string;
  /** Language of the *receiver* module that the Graft calls into. */
  language: SupportedLanguage;
  /** npm package (from Vision), e.g. "@graft/npm-…". */
  package: string;
  /** Exported class/object holding the static methods. */
  export: string;
  /** Optional GraftConfig overrides applied before the first call (host, stateless…). */
  graftConfig?: Record<string, unknown>;
  methods?: GraftMethodSpec[];
}

export interface GraftConfigFile {
  grafts: GraftServiceConfig[];
}

/** "number", "number[]", "string", "boolean", "integer", "object", "unknown", or JSON Schema. */
export function parseGraftType(spec: GraftTypeSpec | undefined): TypeDescriptor {
  if (spec === undefined) return { type: "unknown" };
  if (typeof spec !== "string") return jsonSchemaToType(spec);
  const s = spec.trim();
  if (s.endsWith("[]")) return { type: "array", items: parseGraftType(s.slice(0, -2)) };
  if (["string", "number", "integer", "boolean", "object", "null"].includes(s)) return { type: s as TypeDescriptor["type"] };
  return { type: "unknown" };
}

export function graftServiceDefinition(cfg: GraftServiceConfig): ServiceDefinition {
  const now = new Date().toISOString();
  return {
    id: cfg.serviceId,
    name: cfg.name,
    language: cfg.language,
    integration: "graft",
    adapterId: cfg.package,
    enabled: true,
    createdAt: now,
    updatedAt: now
  };
}

export function graftFunctions(cfg: GraftServiceConfig, methods = cfg.methods ?? []): FunctionDefinition[] {
  return methods.map((m) => ({
    id: functionId(cfg.serviceId, m.name),
    serviceId: cfg.serviceId,
    remoteName: m.name,
    displayName: m.displayName ?? humanize(m.name),
    description: m.description ?? `${cfg.export}.${m.name} via generated Graft ${cfg.package}`,
    language: cfg.language,
    invocation: "graft",
    parameters: m.params.map((p) => ({
      name: p.name,
      description: p.description,
      type: parseGraftType(p.type),
      required: p.required ?? true
    })),
    output: parseGraftType(m.returns),
    isIdempotent: m.idempotent,
    role: "function"
  }));
}
