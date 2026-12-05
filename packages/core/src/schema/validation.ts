import type { TypeDescriptor, WorkflowValue } from "./types";

// Port type compatibility (PRD §13.3). Conservative by design.

export type Compatibility =
  | "compatible"
  | "runtime" // unknown on either side: check the value at execution time
  | "conversion" // needs an explicit conversion node
  | "incompatible";

export function checkCompatibility(source: TypeDescriptor, target: TypeDescriptor): Compatibility {
  if (source.type === "unknown" || target.type === "unknown") return "runtime";
  if (source.type === target.type) {
    if (source.type === "array") {
      if (!source.items || !target.items) return "runtime";
      const inner = checkCompatibility(source.items, target.items);
      return inner === "incompatible" ? "conversion" : inner;
    }
    if (source.type === "object") {
      if (!target.properties || !target.requiredProperties?.length) return "compatible";
      if (!source.properties) return "runtime";
      for (const key of target.requiredProperties) {
        const s = source.properties[key];
        const t = target.properties[key];
        if (!s) return "runtime";
        if (t && checkCompatibility(s, t) === "incompatible") return "incompatible";
      }
      return "compatible";
    }
    return "compatible";
  }
  if (source.type === "integer" && target.type === "number") return "compatible";
  if (source.type === "null" && target.nullable) return "compatible";
  if (source.type === "number" && target.type === "integer") return "conversion";
  if (target.type === "string") return "conversion"; // number→string, object→string (serialize)
  if (source.type === "array" && target.type === "array") return "conversion";
  return "incompatible";
}

/** Infer a descriptor from a concrete value (used for runtime checks and literal display). */
export function describeValue(value: WorkflowValue | undefined): TypeDescriptor {
  if (value === undefined) return { type: "unknown" };
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    const first = value.find((v) => v !== null);
    return { type: "array", items: first === undefined ? { type: "unknown" } : describeValue(first) };
  }
  switch (typeof value) {
    case "string":
      return { type: "string" };
    case "number":
      return { type: Number.isInteger(value) ? "integer" : "number" };
    case "boolean":
      return { type: "boolean" };
    default:
      return { type: "object" };
  }
}

/** Check a concrete value against a declared type. Returns a message on mismatch. */
export function validateValue(value: WorkflowValue, type: TypeDescriptor, path = "value"): string | null {
  if (type.type === "unknown") return null;
  if (value === null) return type.nullable || type.type === "null" ? null : `${path} must not be null`;
  switch (type.type) {
    case "string":
      return typeof value === "string" ? null : `${path} must be a string`;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : `${path} must be a number`;
    case "integer":
      return typeof value === "number" && Number.isInteger(value) ? null : `${path} must be an integer`;
    case "boolean":
      return typeof value === "boolean" ? null : `${path} must be a boolean`;
    case "null":
      return `${path} must be null`;
    case "array": {
      if (!Array.isArray(value)) return `${path} must be an array`;
      if (!type.items) return null;
      for (let i = 0; i < value.length; i++) {
        const m = validateValue(value[i], type.items, `${path}[${i}]`);
        if (m) return m;
      }
      return null;
    }
    case "object": {
      if (typeof value !== "object" || Array.isArray(value)) return `${path} must be an object`;
      for (const key of type.requiredProperties ?? []) {
        if (!(key in value)) return `${path}.${key} is required`;
      }
      return null;
    }
  }
}

export function formatType(t: TypeDescriptor | undefined): string {
  if (!t) return "unknown";
  const base = t.type === "array" ? `${formatType(t.items)}[]` : t.type;
  return t.nullable ? `${base}?` : base;
}
