import { workflowDocumentSchema, type WorkflowDocument } from "@polymuse/core";

// Export (PRD §7.7): graph, function refs, inputs, layout. Never credentials.

const SECRET_KEY = /(secret|token|password|passwd|api[-_]?key|project[-_]?key|authorization|bearer)/i;

/** Strip anything that could carry a secret. Credential *references* are opaque ids
 *  into the local store and are dropped too, so an export is safe to share. */
export function sanitizeForExport(doc: WorkflowDocument): WorkflowDocument {
  const parsed = workflowDocumentSchema.parse(doc) as WorkflowDocument; // also drops unknown keys
  return {
    ...parsed,
    services: parsed.services.map(({ credentialReference: _ref, ...s }) => ({
      ...s,
      endpoint: s.endpoint ? stripUrlCredentials(s.endpoint) : undefined
    })),
    nodes: parsed.nodes.map((n) => ({
      ...n,
      parameters: Object.fromEntries(Object.entries(n.parameters).filter(([k]) => !SECRET_KEY.test(k)))
    }))
  };
}

export function stripUrlCredentials(url: string): string {
  try {
    const u = new URL(url);
    u.username = "";
    u.password = "";
    for (const k of [...u.searchParams.keys()]) if (SECRET_KEY.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

export function exportWorkflowJson(doc: WorkflowDocument): string {
  return JSON.stringify(sanitizeForExport(doc), null, 2);
}
