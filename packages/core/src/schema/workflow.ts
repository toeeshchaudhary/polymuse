import { z } from "zod";
import type { WorkflowDocument, WorkflowValue } from "./types";

// Runtime validation for imported/persisted documents (PRD §7.7, §19.2).

export const workflowValueSchema: z.ZodType<WorkflowValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(workflowValueSchema),
    z.record(z.string(), workflowValueSchema)
  ])
);

const languageSchema = z.enum([
  "python",
  "javascript",
  "typescript",
  "java",
  "csharp",
  "php",
  "ruby",
  "native",
  "unknown"
]);
const invocationSchema = z.enum(["mcp", "graft", "local"]);

export const serviceDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  language: languageSchema,
  integration: invocationSchema,
  endpoint: z.string().optional(),
  adapterId: z.string().optional(),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  credentialReference: z.string().optional()
});

export const workflowNodeSchema = z.object({
  id: z.string().min(1),
  key: z
    .string()
    .regex(/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/, "key must start with a letter or _ and use letters, digits, _ or -")
    .optional(),
  functionId: z.string().min(1),
  functionVersion: z.string().optional(),
  label: z.string().optional(),
  position: z.object({ x: z.number(), y: z.number() }),
  parameters: z.record(z.string(), workflowValueSchema),
  config: z.object({
    timeoutMs: z.number().int().positive().optional(),
    disabled: z.boolean().optional(),
    retryCount: z.number().int().min(0).max(5).optional()
  })
});

export const workflowEdgeSchema = z.object({
  id: z.string().min(1),
  sourceNodeId: z.string().min(1),
  sourceOutput: z.string().min(1),
  targetNodeId: z.string().min(1),
  targetParameter: z.string().min(1),
  propertyPath: z.array(z.string()).optional()
});

export const workflowDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  app: z
    .object({
      title: z.string().optional(),
      description: z.string().optional(),
      inputs: z.array(z.string()).optional(),
      outputs: z.array(z.string()).optional(),
      autoRun: z.boolean().optional()
    })
    .optional(),
  services: z.array(serviceDefinitionSchema),
  nodes: z.array(workflowNodeSchema),
  edges: z.array(workflowEdgeSchema),
  viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number().positive() }),
  createdAt: z.string(),
  updatedAt: z.string()
});

export function parseWorkflowDocument(input: unknown):
  | { ok: true; document: WorkflowDocument }
  | { ok: false; issues: string[] } {
  const r = workflowDocumentSchema.safeParse(input);
  if (r.success) return { ok: true, document: r.data as WorkflowDocument };
  return {
    ok: false,
    issues: r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
  };
}

let counter = 0;
export function createId(prefix = "id"): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  counter = (counter + 1) % 1e6;
  return `${prefix}_${rand}${counter.toString(36)}`;
}

export function createEmptyWorkflow(name = "untitled"): WorkflowDocument {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: createId("wf"),
    name,
    services: [],
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: now,
    updatedAt: now
  };
}
