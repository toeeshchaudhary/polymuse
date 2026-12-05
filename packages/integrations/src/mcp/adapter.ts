import {
  PolymuseError,
  outcome,
  type FunctionDefinition,
  type InvocationAdapter,
  type InvocationContext,
  type WorkflowValue
} from "@polymuse/core";
import type { McpSession } from "./client";
import { encodeToolArguments, normalizeToolResult } from "./normalization";

/** Invokes Graftcode-exposed functions via MCP tools/call (PRD §12.5). */
export class McpInvocationAdapter implements InvocationAdapter {
  readonly kind = "mcp" as const;

  constructor(private sessions: (serviceId: string) => McpSession | undefined) {}

  async invoke(def: FunctionDefinition, inputs: Record<string, WorkflowValue>, ctx: InvocationContext) {
    const session = this.sessions(def.serviceId);
    if (!session) {
      throw new PolymuseError("SERVICE_DISCONNECTED", `Service "${def.serviceId}" is not connected`);
    }
    const args = encodeToolArguments(def, inputs);
    const raw = await session.callTool(def.remoteName, args, { signal: ctx.signal, timeoutMs: ctx.timeoutMs });
    return outcome(normalizeToolResult(raw, def), raw);
  }
}
