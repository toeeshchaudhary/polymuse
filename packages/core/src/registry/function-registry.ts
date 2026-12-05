import type { FunctionDefinition } from "../schema/types";

type Listener = () => void;

/** Normalised tail of a remote name, used to re-bind nodes when tool naming differs
 *  between environments (e.g. `calculate_average` vs `Analytics.calculate_average`). */
export function nameKey(remoteName: string): string {
  const tail = remoteName.split(/[.:/]/).pop() ?? remoteName;
  return tail.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

export class FunctionRegistry {
  private fns = new Map<string, FunctionDefinition>();
  private listeners = new Set<Listener>();

  register(def: FunctionDefinition): void {
    this.fns.set(def.id, def);
    this.emit();
  }

  /** Replace every function belonging to a service in one go (discovery refresh). */
  replaceService(serviceId: string, defs: FunctionDefinition[]): void {
    for (const [id, d] of this.fns) if (d.serviceId === serviceId) this.fns.delete(id);
    for (const d of defs) this.fns.set(d.id, d);
    this.emit();
  }

  removeService(serviceId: string): void {
    this.replaceService(serviceId, []);
  }

  get(id: string): FunctionDefinition | undefined {
    return this.fns.get(id);
  }

  has(id: string): boolean {
    return this.fns.has(id);
  }

  list(): FunctionDefinition[] {
    return [...this.fns.values()];
  }

  byService(serviceId: string): FunctionDefinition[] {
    return this.list().filter((d) => d.serviceId === serviceId);
  }

  /**
   * Resolve a function id that may no longer exist verbatim. Tries exact id, then
   * same service + matching name tail, then any service with matching name tail
   * when that match is unique.
   */
  resolve(functionId: string): FunctionDefinition | undefined {
    const exact = this.fns.get(functionId);
    if (exact) return exact;
    const sep = functionId.indexOf("::");
    if (sep < 0) return undefined;
    const serviceId = functionId.slice(0, sep);
    const key = nameKey(functionId.slice(sep + 2));
    const sameService = this.byService(serviceId).filter((d) => nameKey(d.remoteName) === key);
    if (sameService.length === 1) return sameService[0];
    const anywhere = this.list().filter((d) => d.invocation !== "local" && nameKey(d.remoteName) === key);
    return anywhere.length === 1 ? anywhere[0] : undefined;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}

export function functionId(serviceId: string, remoteName: string): string {
  return `${serviceId}::${remoteName}`;
}
