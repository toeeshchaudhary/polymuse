/**
 * Resolve VS Code color-theme contributions into a Monaco theme plus CSS custom
 * properties for the Polymuse shell and canvas. Theme includes are followed with
 * cycle detection; inherited colors are merged before overrides.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ExtensionTheme, ExtensionThemeToken } from "@polymuse/ide-protocol";
import { parseJsonc } from "./jsonc";
import { contributionPath, type ExtensionManifest, type ThemeContribution } from "./manifest";

interface RawTheme {
  name?: string;
  include?: string;
  colors?: Record<string, unknown>;
  tokenColors?: unknown[];
  semanticHighlighting?: boolean;
}

const MAX_INCLUDE_DEPTH = 8;

function isInside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function readThemeFile(root: string, rel: string): RawTheme {
  const file = path.resolve(root, rel);
  if (!isInside(root, file)) throw new Error(`Theme file escapes the package: ${rel}`);
  if (!existsSync(file)) throw new Error(`Theme file is missing: ${rel}`);
  const parsed = parseJsonc<RawTheme>(readFileSync(file, "utf8"));
  if (!parsed || typeof parsed !== "object") throw new Error(`Theme file is not an object: ${rel}`);
  return parsed;
}

function normalizeToken(raw: unknown): ExtensionThemeToken | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { scope?: unknown; settings?: Record<string, unknown> };
  const scope = r.scope;
  if (scope !== undefined && typeof scope !== "string" && !(Array.isArray(scope) && scope.every((x) => typeof x === "string"))) return null;
  const settings = r.settings ?? {};
  const out: ExtensionThemeToken["settings"] = {};
  for (const key of ["foreground", "background", "fontStyle"] as const) {
    const v = settings[key];
    if (typeof v === "string" && v) out[key] = v;
  }
  if (!out.foreground && !out.background && !out.fontStyle) return null;
  return { scope: scope as string | string[] | undefined, settings: out };
}

interface Resolved {
  colors: Record<string, string>;
  tokenColors: ExtensionThemeToken[];
  uiTheme: ExtensionTheme["uiTheme"];
}

function normalizeUiTheme(value: unknown): ExtensionTheme["uiTheme"] | undefined {
  switch (value) {
    case "vs-dark":
    case "dark":
      return "vs-dark";
    case "vs":
    case "light":
      return "vs";
    case "hc-black":
      return "hc-black";
    case "hc-light":
      return "hc-light";
    default:
      return undefined;
  }
}

function resolveTheme(root: string, rel: string, contributionUi: unknown): Resolved {
  const seen = new Set<string>();
  const fallback = normalizeUiTheme(contributionUi) ?? "vs-dark";
  const walk = (fileRel: string, depth: number): Resolved => {
    const file = path.resolve(root, fileRel);
    if (seen.has(file)) throw new Error(`Theme include cycle at ${fileRel}`);
    if (depth > MAX_INCLUDE_DEPTH) throw new Error("Theme includes are nested too deeply.");
    seen.add(file);
    const raw = readThemeFile(root, fileRel);
    let base: Resolved = { colors: {}, tokenColors: [], uiTheme: fallback };
    if (typeof raw.include === "string" && raw.include.trim()) {
      const includePath = raw.include.trim();
      const target = includePath.startsWith(".") ? path.resolve(path.dirname(fileRel), includePath) : includePath;
      base = walk(path.relative(root, target), depth + 1);
    }
    const colors: Record<string, string> = { ...base.colors };
    for (const [k, v] of Object.entries(raw.colors ?? {})) {
      if (typeof v === "string" && /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v.trim())) colors[k] = v.trim();
    }
    const tokenColors = [...base.tokenColors];
    for (const t of Array.isArray(raw.tokenColors) ? raw.tokenColors : []) {
      const n = normalizeToken(t);
      if (n) tokenColors.push(n);
    }
    const uiTheme = normalizeUiTheme((raw as { type?: unknown }).type) ?? base.uiTheme;
    return { colors, tokenColors, uiTheme };
  };
  return walk(rel, 0);
}

function tokenRules(tokens: ExtensionThemeToken[]): { token: string; foreground?: string; background?: string; fontStyle?: string }[] {
  const rules: { token: string; foreground?: string; background?: string; fontStyle?: string }[] = [];
  for (const t of tokens) {
    // Monaco matches one selector per rule; a TextMate scope list has to become several rules.
    const selectors = Array.isArray(t.scope) ? t.scope : typeof t.scope === "string" ? t.scope.split(",") : [];
    for (const rawSelector of selectors) {
      const scope = rawSelector.trim();
      if (!scope) continue; // a rule with no scope is the theme's default; Monaco's theme base covers it
      const rule: { token: string; foreground?: string; background?: string; fontStyle?: string } = { token: scope };
      if (t.settings.foreground) rule.foreground = t.settings.foreground.replace(/^#/, "");
      if (t.settings.background) rule.background = t.settings.background.replace(/^#/, "");
      if (t.settings.fontStyle) rule.fontStyle = t.settings.fontStyle;
      rules.push(rule);
    }
  }
  return rules;
}

const pick = (colors: Record<string, string>, keys: string[]): string | undefined => {
  for (const k of keys) if (colors[k]) return colors[k];
  return undefined;
};

/** Workbench colors → Polymuse design tokens (the shell and canvas read these). */
export function cssVarsFor(colors: Record<string, string>): Record<string, string> {
  const vars: Record<string, string> = {};
  const set = (name: string, keys: string[]) => {
    const v = pick(colors, keys);
    if (v) vars[name] = v;
  };
  set("--color-obsidian", ["editor.background"]);
  set("--color-panel", ["sideBar.background", "activityBar.background", "titleBar.activeBackground", "statusBar.background", "panel.background", "terminal.background"]);
  set("--color-slate", ["editorWidget.background", "editorSuggestWidget.background"]);
  set("--color-input", ["input.background", "dropdown.background"]);
  set("--color-elevated", ["menu.background", "quickInput.background", "notification.background", "editorWidget.background"]);
  set("--color-toolbar", ["titleBar.activeBackground", "commandCenter.background"]);
  set("--color-hover", ["list.hoverBackground", "toolbar.hoverBackground", "menu.selectionBackground"]);
  set("--color-selected", ["list.activeSelectionBackground", "list.inactiveSelectionBackground", "editor.selectionBackground"]);
  set("--color-border", ["panel.border", "sideBar.border", "editorGroup.border", "contrastBorder", "titleBar.border"]);
  set("--color-border-strong", ["editorWidget.border", "input.border", "dropdown.border"]);
  set("--color-text", ["editor.foreground", "foreground", "sideBar.foreground"]);
  set("--color-bright", ["editor.foreground", "titleBar.activeForeground", "sideBarTitle.foreground"]);
  set("--color-muted", ["descriptionForeground", "sideBar.foreground", "statusBar.foreground", "tab.inactiveForeground"]);
  set("--color-faint", ["disabledForeground", "tab.inactiveForeground", "statusBar.foreground"]);
  set("--color-accent", ["button.background", "focusBorder", "textLink.foreground", "activityBar.activeBorder"]);
  set("--color-accent-hover", ["button.hoverBackground", "textLink.activeForeground"]);
  set("--color-accent-text", ["textLink.foreground", "focusBorder", "editorLink.activeForeground"]);
  set("--color-success", ["terminal.ansiGreen", "charts.green", "testing.iconPassed"]);
  set("--color-warn", ["terminal.ansiYellow", "charts.yellow", "editorWarning.foreground"]);
  set("--color-error", ["terminal.ansiRed", "charts.red", "editorError.foreground"]);
  return vars;
}

export function monacoThemeFor(theme: ExtensionTheme) {
  return {
    base: theme.uiTheme,
    inherit: true,
    rules: tokenRules(theme.tokenColors),
    colors: { ...theme.colors }
  };
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function resolveThemes(packageId: string, packageName: string, dir: string, manifest: ExtensionManifest): ExtensionTheme[] {
  const contributions = Array.isArray(manifest.contributes?.themes) ? manifest.contributes.themes : [];
  const out: ExtensionTheme[] = [];
  const used = new Set<string>();
  for (const raw of contributions as ThemeContribution[]) {
    let rel: string;
    try {
      rel = contributionPath(raw.path, "Theme");
    } catch {
      continue;
    }
    let resolved: Resolved;
    try {
      resolved = resolveTheme(dir, rel, raw.uiTheme);
    } catch {
      continue;
    }
    const label = raw.label || path.basename(rel, path.extname(rel));
    let themeId = raw.id || slug(label) || "theme";
    if (used.has(themeId)) themeId = `${themeId}-${used.size}`;
    used.add(themeId);
    out.push({
      id: `${packageId}/${themeId}`,
      packageId,
      packageName,
      themeId,
      label,
      uiTheme: resolved.uiTheme,
      colors: resolved.colors,
      tokenColors: resolved.tokenColors,
      cssVars: cssVarsFor(resolved.colors)
    });
  }
  return out;
}
