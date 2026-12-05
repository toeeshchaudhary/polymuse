import {
  PolymuseError,
  type FunctionDefinition,
  type InvocationAdapter,
  type InvocationContext,
  type WorkflowValue
} from "@polymuse/core";
import { nativeImpls } from "./functions";
import { noSystem, type SystemBridge } from "./system";

/**
 * Executes built-in blocks in-process (PRD §12.5 LocalInvocationAdapter). Blocks that reach
 * outside the graph (database, network, secrets, other workflows) go through `system`.
 */
export class LocalInvocationAdapter implements InvocationAdapter {
  readonly kind = "local" as const;

  constructor(private system: SystemBridge = noSystem) {}

  async invoke(def: FunctionDefinition, inputs: Record<string, WorkflowValue>, ctx?: InvocationContext) {
    const impl = nativeImpls[def.remoteName];
    if (!impl) throw new PolymuseError("UNKNOWN_NATIVE", `No native implementation for "${def.remoteName}"`);
    return impl(inputs, { runId: ctx?.runId ?? "-", nodeId: ctx?.nodeId ?? "-", signal: ctx?.signal, system: this.system });
  }
}
