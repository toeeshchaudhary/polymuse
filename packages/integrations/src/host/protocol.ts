import type { WorkflowValue } from "@polymuse/core";
import type { GraftServiceConfig } from "../graft/registry";
import type { McpCallResultLike, McpToolLike } from "../mcp/normalization";

// Wire protocol between the editor and the generic execution host (PRD §10.6).
// Deliberately generic: there is NO per-function method here. Any function is reached
// through mcp.callTool or graft.invoke with its name as data.

export const HOST_PROTOCOL_VERSION = 1;
export const DEFAULT_HOST_URL = "ws://127.0.0.1:7077";

export interface HostMethods {
  ping: { params: Record<string, never>; result: { ok: true; version: number; grafts: number; uptimeMs: number } };
  "mcp.connect": {
    params: { sessionId: string; url: string; headers?: Record<string, string> };
    result: { transport?: string; serverInfo?: { name?: string; version?: string } };
  };
  "mcp.listTools": { params: { sessionId: string }; result: McpToolLike[] };
  "mcp.callTool": {
    params: { sessionId: string; name: string; arguments: Record<string, unknown>; timeoutMs?: number };
    result: McpCallResultLike;
  };
  "mcp.ping": { params: { sessionId: string }; result: { ok: true } };
  "mcp.close": { params: { sessionId: string }; result: { ok: true } };
  "graft.services": {
    params: Record<string, never>;
    result: (GraftServiceConfig & { available: boolean; error?: string })[];
  };
  "graft.invoke": {
    params: { serviceId: string; method: string; args: WorkflowValue[]; timeoutMs?: number };
    result: { value: unknown };
  };
  "graft.reload": { params: Record<string, never>; result: { ok: true; count: number } };
}

export type HostMethod = keyof HostMethods;

export interface HostRequest<M extends HostMethod = HostMethod> {
  id: number;
  method: M;
  params: HostMethods[M]["params"];
}

export type HostResponse =
  | { id: number; result: unknown }
  | { id: number; error: { code: string; message: string; details?: unknown } };
