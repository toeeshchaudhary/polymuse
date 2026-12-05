import {
  PolymuseError,
  outcome,
  type FunctionDefinition,
  type InvocationAdapter,
  type InvocationContext,
  type WorkflowValue
} from "@polymuse/core";

/**
 * Calls a method on a generated Graft. The actual call happens wherever the Graft
 * package is installed (the Node execution host); this adapter only needs a function
 * that performs `serviceId.method(...positionalArgs)`.
 */
export type GraftInvoker = (
  serviceId: string,
  method: string,
  args: WorkflowValue[],
  ctx: InvocationContext
) => Promise<unknown>;

export class GraftInvocationAdapter implements InvocationAdapter {
  readonly kind = "graft" as const;

  constructor(private invoker: GraftInvoker) {}

  async invoke(def: FunctionDefinition, inputs: Record<string, WorkflowValue>, ctx: InvocationContext) {
    // Generated Grafts take positional args: order follows the declared parameter list.
    const args = def.parameters.map((p) => (inputs[p.name] === undefined ? null : inputs[p.name]));
    while (args.length && args[args.length - 1] === null && !def.parameters[args.length - 1].required) args.pop();
    const raw = await this.invoker(def.serviceId, def.remoteName, args, ctx);
    return outcome(toWorkflowValue(raw), raw);
  }
}

/** Generated callers may return class instances, Dates, BigInts… keep it JSON-safe. */
export function toWorkflowValue(v: unknown): WorkflowValue {
  if (v === undefined || v === null) return null;
  if (typeof v === "bigint") {
    if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < BigInt(Number.MIN_SAFE_INTEGER)) return v.toString();
    return Number(v);
  }
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString();
  try {
    return JSON.parse(JSON.stringify(v)) as WorkflowValue;
  } catch {
    throw new PolymuseError("UNSERIALIZABLE_RESULT", "Graft returned a value that cannot be serialised to JSON");
  }
}
