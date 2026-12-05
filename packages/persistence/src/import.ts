import { parseWorkflowDocument, type WorkflowDocument } from "@polymuse/core";
import { sanitizeForExport } from "./export";

export type ImportResult = { ok: true; document: WorkflowDocument } | { ok: false; issues: string[] };

const MAX_IMPORT_BYTES = 5_000_000;

/** Validate an untrusted workflow file before it touches the editor (PRD §19.2). */
export function importWorkflowJson(text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, issues: ["File is larger than 5 MB"] };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { ok: false, issues: [`Not valid JSON: ${e instanceof Error ? e.message : String(e)}`] };
  }
  const r = parseWorkflowDocument(data);
  if (!r.ok) return r;
  const ids = new Set<string>();
  for (const n of r.document.nodes) {
    if (ids.has(n.id)) return { ok: false, issues: [`Duplicate node id "${n.id}"`] };
    ids.add(n.id);
  }
  return { ok: true, document: sanitizeForExport(r.document) };
}
