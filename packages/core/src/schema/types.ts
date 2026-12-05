// Polymuse core data model (PRD §11). Framework-independent: no React, no transport.

export type PrimitiveValue = string | number | boolean | null;

export type WorkflowValue =
  | PrimitiveValue
  | WorkflowValue[]
  | { [key: string]: WorkflowValue };

export type ValueType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "array"
  | "object"
  | "null"
  | "unknown";

export interface TypeDescriptor {
  type: ValueType;
  nullable?: boolean;
  items?: TypeDescriptor;
  properties?: Record<string, TypeDescriptor>;
  requiredProperties?: string[];
  /** Original schema fragment, kept when we classified conservatively. */
  raw?: unknown;
}

export type SupportedLanguage =
  | "python"
  | "javascript"
  | "typescript"
  | "java"
  | "csharp"
  | "php"
  | "ruby"
  | "native"
  | "unknown";

export type InvocationKind = "mcp" | "graft" | "local";

export interface FunctionParameter {
  name: string;
  displayName?: string;
  description?: string;
  type: TypeDescriptor;
  required: boolean;
  defaultValue?: WorkflowValue;
  /** Fixed choices (the editor shows a picker). */
  options?: string[];
  /** Long text (SQL, templates): the editor shows a multi-line box. */
  multiline?: boolean;
  /** Filled in by the runtime (e.g. the request a route trigger received); not shown or set by hand. */
  hidden?: boolean;
}

/** UI hint for native nodes so the editor knows how to render them. */
export type NodeRole = "input" | "function" | "output" | "utility";

export interface FunctionDefinition {
  id: string;
  serviceId: string;
  remoteName: string;
  displayName: string;
  description?: string;

  language: SupportedLanguage;
  invocation: InvocationKind;

  parameters: FunctionParameter[];
  output: TypeDescriptor;

  version?: string;
  schemaFingerprint?: string;

  isReadOnly?: boolean;
  isIdempotent?: boolean;

  role?: NodeRole;
  /** Library group for built-in blocks, e.g. "Triggers", "Data", "Logic", "Web". */
  category?: string;
  /**
   * Runs even when an upstream branch was skipped (an "If" that didn't pass): the skipped
   * inputs are simply missing. Used by blocks that join branches, like "First of".
   */
  acceptsSkipped?: boolean;
  /** Output-node renderer. "visual" picks the best view (image, chart, table, JSON) like a notebook cell. */
  renderer?: "json" | "text" | "chart" | "table" | "visual";
}

export interface ServiceDefinition {
  id: string;
  name: string;

  language: SupportedLanguage;
  integration: InvocationKind;

  endpoint?: string;
  adapterId?: string;

  enabled: boolean;

  createdAt: string;
  updatedAt: string;

  /** Opaque reference into a local secret store. Never the secret itself. */
  credentialReference?: string;
}

export interface WorkflowNode {
  id: string;
  /**
   * Stable name apps and the API use for an input, output or trigger block. Survives the
   * node being recreated or relabelled on the canvas. Falls back to the node id.
   */
  key?: string;
  functionId: string;
  functionVersion?: string;
  label?: string;
  position: { x: number; y: number };
  parameters: Record<string, WorkflowValue>;
  config: {
    timeoutMs?: number;
    disabled?: boolean;
    retryCount?: number;
  };
}

/** The single output port every node exposes. */
export const RESULT_PORT = "result";

export interface WorkflowEdge {
  id: string;
  sourceNodeId: string;
  sourceOutput: string;
  targetNodeId: string;
  targetParameter: string;
  propertyPath?: string[];
}

/**
 * A workflow as an app: a form for its input blocks, a Run button and its outputs.
 * Every workflow can open as an app; this only customises the title and what shows.
 */
export interface WorkflowApp {
  title?: string;
  description?: string;
  /** Input node ids to show, in order. Default: every input node, top to bottom. */
  inputs?: string[];
  /** Output node ids to show, in order. Default: every output node, top to bottom. */
  outputs?: string[];
  /** Run automatically when the app opens (and after an input changes, debounced). */
  autoRun?: boolean;
}

export interface WorkflowDocument {
  schemaVersion: 1;
  id: string;
  name: string;
  description?: string;
  app?: WorkflowApp;
  services: ServiceDefinition[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  viewport: { x: number; y: number; zoom: number };
  createdAt: string;
  updatedAt: string;
}

export type NodeExecutionStatus =
  | "pending"
  | "ready"
  | "running"
  | "success"
  | "failed"
  | "blocked"
  | "cancelled"
  | "skipped";

export interface ExecutionError {
  code: string;
  message: string;
  details?: WorkflowValue;
}

export interface NodeExecutionResult {
  nodeId: string;
  runId: string;
  status: NodeExecutionStatus;
  resolvedInputs?: Record<string, WorkflowValue>;
  output?: WorkflowValue;
  /** Untouched transport response, for debugging (e.g. raw MCP CallToolResult). */
  raw?: unknown;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  error?: ExecutionError;
  attempts?: number;
}

export type WorkflowRunStatus = "running" | "success" | "partial" | "failed" | "cancelled";

export interface InvocationContext {
  runId: string;
  nodeId: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

/** What an adapter returns. `raw` is optional and only used for debugging. */
export interface InvocationOutcome {
  value: WorkflowValue;
  raw?: unknown;
}

export interface InvocationAdapter {
  readonly kind: InvocationKind;
  invoke(
    definition: FunctionDefinition,
    inputs: Record<string, WorkflowValue>,
    context: InvocationContext
  ): Promise<WorkflowValue | InvocationOutcome>;
}

/**
 * Thrown by a block to say "this branch doesn't run" (an If whose condition is false). The
 * node is marked skipped and so is everything downstream, unless a block accepts skipped
 * inputs. A skip is not a failure.
 */
export const SKIP_CODE = "BRANCH_SKIPPED";

/** Errors thrown by adapters should use this so the engine can keep the code. */
export class PolymuseError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: WorkflowValue
  ) {
    super(message);
    this.name = "PolymuseError";
  }
}

export function isInvocationOutcome(v: unknown): v is InvocationOutcome {
  return typeof v === "object" && v !== null && OUTCOME_MARK.has(v);
}

const OUTCOME_MARK = new WeakSet<object>();
/** Adapters wrap results with this to attach raw responses unambiguously. */
export function outcome(value: WorkflowValue, raw?: unknown): InvocationOutcome {
  const o: InvocationOutcome = { value, raw };
  OUTCOME_MARK.add(o);
  return o;
}
