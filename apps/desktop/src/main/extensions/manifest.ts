/**
 * extension/package.json inspection: identity, contributions and how much of a package
 * Polymuse can actually activate.
 */
import type { ExtensionCompatibility, ExtensionFeature, ExtensionFeatureKind } from "@polymuse/ide-protocol";
import { parseJsonc } from "./jsonc";

export interface ThemeContribution {
  id?: string;
  label?: string;
  uiTheme?: string;
  path?: string;
}

export interface SnippetContribution {
  language?: string;
  path?: string;
}

export interface Contributes {
  themes?: ThemeContribution[];
  snippets?: SnippetContribution[];
  commands?: { command?: string; title?: string }[];
  languages?: { id?: string; extensions?: string[] }[];
  grammars?: { language?: string; scopeName?: string; path?: string }[];
  [key: string]: unknown;
}

export interface ExtensionManifest {
  name: string;
  publisher: string;
  version: string;
  displayName?: string;
  description?: string;
  engines?: Record<string, string>;
  main?: string;
  browser?: string;
  activationEvents?: string[];
  extensionDependencies?: string[];
  extensionPack?: string[];
  dependencies?: string[];
  contributes?: Contributes;
  icon?: string;
  license?: string;
  categories?: string[];
  repository?: string | { url?: string };
  homepage?: string;
  bugs?: string | { url?: string };
  [key: string]: unknown;
}

export interface ContributionSummary {
  features: ExtensionFeature[];
  compatibility: ExtensionCompatibility;
  compatibilityDetail: string;
  /** Contribution identifiers, for the details view. */
  contributionIds: string[];
  hasExecutableCode: boolean;
}

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function validPath(p: unknown): p is string {
  return typeof p === "string" && p.length > 0 && !p.includes("\u0000") && !p.startsWith("/") && !p.split("/").includes("..");
}

export function parseManifest(text: string): ExtensionManifest {
  const raw = parseJsonc<Record<string, unknown>>(text);
  return normalizeManifest(raw);
}

function normalizeManifest(raw: Record<string, unknown>): ExtensionManifest {
  const manifest = raw as ExtensionManifest;
  if (!manifest || typeof manifest !== "object") throw new Error("package.json is not an object.");
  if (typeof manifest.name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(manifest.name)) throw new Error("package.json has no valid name.");
  if (typeof manifest.publisher !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(manifest.publisher)) throw new Error("package.json has no valid publisher.");
  if (typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(manifest.version)) throw new Error("package.json has no valid semver version.");
  return manifest;
}

/** Contribution paths must stay inside the package directory. */
export function contributionPath(ok: unknown, what: string): string {
  if (!validPath(ok)) throw new Error(`${what} path is missing or unsafe.`);
  return ok;
}

export function summarizeContributions(m: ExtensionManifest): ContributionSummary {
  const c = m.contributes ?? {};
  const features: ExtensionFeature[] = [];
  const ids: string[] = [];

  const themes = asArray<ThemeContribution>(c.themes).filter((t) => validPath(t.path));
  if (themes.length) {
    features.push({ kind: "themes", label: plural(themes.length, "color theme", "color themes"), declarative: true });
    ids.push(...themes.map((t) => t.label ?? t.id ?? "theme").slice(0, 8));
  }

  const snippets = asArray<SnippetContribution>(c.snippets).filter((s) => validPath(s.path));
  if (snippets.length) {
    const langs = [...new Set(snippets.map((s) => s.language).filter((l): l is string => !!l))];
    features.push({
      kind: "snippets",
      label: langs.length ? `${plural(snippets.length, "snippet pack", "snippet packs")} · ${langs.slice(0, 3).join(", ")}` : plural(snippets.length, "snippet pack", "snippet packs"),
      declarative: true
    });
    ids.push(...langs.slice(0, 8));
  }

  const commands = asArray<{ command?: string }>(c.commands).filter((x) => !!x.command);
  if (commands.length) {
    features.push({ kind: "commands", label: plural(commands.length, "command", "commands"), declarative: false });
    ids.push(...commands.map((x) => x.command!).slice(0, 8));
  }

  const languages = asArray<{ id?: string }>(c.languages).filter((x) => !!x.id);
  if (languages.length) features.push({ kind: "languages", label: plural(languages.length, "language", "languages"), declarative: false });
  const grammars = asArray<unknown>(c.grammars);
  if (grammars.length) features.push({ kind: "grammars", label: plural(grammars.length, "grammar", "grammars"), declarative: false });

  const known = new Set(["themes", "snippets", "commands", "languages", "grammars"]);
  for (const key of Object.keys(c)) {
    if (known.has(key)) continue;
    const value = c[key];
    if (Array.isArray(value) && value.length) features.push({ kind: "other", label: `${key}`, declarative: false });
  }

  const hasExecutableCode = !!(m.main || m.browser);
  const declarative = features.filter((f) => f.declarative);
  let compatibility: ExtensionCompatibility;
  let detail: string;
  if (declarative.length && !hasExecutableCode) {
    compatibility = "supported";
    detail = "Themes and snippets activate directly in the editor.";
  } else if (declarative.length && hasExecutableCode) {
    compatibility = "partial";
    detail = "Themes and snippets activate. The package also ships code, which Polymuse does not run yet.";
  } else if (hasExecutableCode) {
    compatibility = "partial";
    detail = "Installed, but this package's features come from code Polymuse does not run yet.";
  } else {
    compatibility = "unsupported";
    detail = "This package declares nothing Polymuse can activate yet.";
  }

  return { features, compatibility, compatibilityDetail: detail, contributionIds: ids, hasExecutableCode };
}

export function iconPathFor(m: ExtensionManifest): string | undefined {
  return validPath(m.icon) ? m.icon : undefined;
}
