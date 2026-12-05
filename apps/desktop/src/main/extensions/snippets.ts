/**
 * Resolve VS Code snippet contributions into plain data the renderer can register
 * with Monaco completion providers (tab stops and placeholders are preserved).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ExtensionSnippet, ExtensionSnippetSet } from "@polymuse/ide-protocol";
import { parseJsonc } from "./jsonc";
import { contributionPath, type ExtensionManifest, type SnippetContribution } from "./manifest";

interface RawSnippet {
  prefix?: string | string[];
  body?: string | string[];
  description?: string;
  scope?: string;
  isFileTemplate?: boolean;
}

const MAX_SNIPPET_FILE_BYTES = 2 * 1024 * 1024;

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function normalizeSnippet(name: string, raw: unknown): ExtensionSnippet | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as RawSnippet;
  const prefix = Array.isArray(r.prefix) ? r.prefix.filter((p): p is string => typeof p === "string" && p.length > 0) : typeof r.prefix === "string" && r.prefix ? [r.prefix] : [];
  const body = Array.isArray(r.body) ? r.body.filter((b): b is string => typeof b === "string") : typeof r.body === "string" ? [r.body] : [];
  if (!prefix.length || !body.length) return null;
  return {
    name,
    prefix,
    body,
    description: typeof r.description === "string" ? r.description : undefined,
    scope: typeof r.scope === "string" ? r.scope : undefined
  };
}

export function resolveSnippetSets(packageId: string, packageName: string, dir: string, manifest: ExtensionManifest): ExtensionSnippetSet[] {
  const contributions = Array.isArray(manifest.contributes?.snippets) ? manifest.contributes.snippets : [];
  const out: ExtensionSnippetSet[] = [];
  for (const [index, raw] of (contributions as SnippetContribution[]).entries()) {
    let rel: string;
    try {
      rel = contributionPath(raw.path, "Snippet");
    } catch {
      continue;
    }
    const file = path.resolve(dir, rel);
    if (!inside(dir, file) || !existsSync(file)) continue;
    const stat = readFileSync(file);
    if (stat.byteLength > MAX_SNIPPET_FILE_BYTES) continue;
    let parsed: Record<string, unknown>;
    try {
      parsed = parseJsonc<Record<string, unknown>>(stat.toString("utf8"));
    } catch {
      continue;
    }
    const snippets: ExtensionSnippet[] = [];
    for (const [name, value] of Object.entries(parsed)) {
      if (name.startsWith("//")) continue;
      const s = normalizeSnippet(name, value);
      if (s) snippets.push(s);
    }
    if (!snippets.length) continue;
    const language = (raw.language || "global").trim() || "global";
    out.push({
      id: `${packageId}/${language}/${index}`,
      packageId,
      packageName,
      language,
      snippets
    });
  }
  return out;
}
