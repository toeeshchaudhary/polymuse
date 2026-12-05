import type { FunctionDefinition, SupportedLanguage, WorkflowValue } from "@polymuse/core";

/** Identity colours: small marks only (dots, badges, port rings), never fields. */
export const LANG_COLOR: Record<SupportedLanguage, string> = {
  python: "#e5c07b",
  typescript: "#3178c6",
  javascript: "#e5c34b",
  java: "#d07a2c",
  csharp: "#9b4f96",
  php: "#8892bf",
  ruby: "#cc342d",
  native: "#8b8b8b",
  unknown: "#6e6e6e"
};

export const LANG_LABEL: Record<SupportedLanguage, string> = {
  python: "Python",
  typescript: "TypeScript",
  javascript: "JavaScript",
  java: "Java",
  csharp: "C#",
  php: "PHP",
  ruby: "Ruby",
  native: "Built-in",
  unknown: "Unknown"
};

export function nodeKindLabel(def: FunctionDefinition | undefined): string {
  if (!def) return "Unresolved";
  if (def.language === "native") return def.role === "input" ? "Input" : def.role === "output" ? "Output" : "Utility";
  return LANG_LABEL[def.language];
}

export function preview(v: WorkflowValue | undefined, max = 60): string {
  if (v === undefined) return "";
  const s =
    typeof v === "string"
      ? v
      : typeof v === "number"
        ? formatNumber(v)
        : JSON.stringify(v, (_k, x) => (typeof x === "number" && !Number.isInteger(x) ? Number(x.toFixed(4)) : x));
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function formatNumber(n: number): string {
  if (Number.isInteger(n)) return n.toLocaleString("en-IN");
  return Math.abs(n) >= 1000 ? n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : String(Number(n.toFixed(4)));
}

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/** Compact relative time: "now", "12s", "4m", "2h". */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 5) return "now";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${Math.round(s / 3600)}h`;
}
