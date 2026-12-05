import {
  PolymuseError,
  type FunctionDefinition,
  type InvocationAdapter,
  type WorkflowValue
} from "@polymuse/core";
import { nativeImpls } from "./functions";

/** Executes built-in native nodes in-process (PRD §12.5 LocalInvocationAdapter). */
export class LocalInvocationAdapter implements InvocationAdapter {
  readonly kind = "local" as const;

  async invoke(def: FunctionDefinition, inputs: Record<string, WorkflowValue>) {
    const impl = nativeImpls[def.remoteName];
    if (!impl) throw new PolymuseError("UNKNOWN_NATIVE", `No native implementation for "${def.remoteName}"`);
    return impl(inputs);
  }
}
