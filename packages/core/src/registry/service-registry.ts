import type { ServiceDefinition } from "../schema/types";

export type ServiceConnectionState =
  | "disconnected"
  | "connecting"
  | "discovering"
  | "connected"
  | "degraded"
  | "failed";

export interface ServiceStatus {
  state: ServiceConnectionState;
  message?: string;
  functionCount?: number;
  lastCheckedAt?: string;
}

type Listener = () => void;

export class ServiceRegistry {
  private services = new Map<string, ServiceDefinition>();
  private status = new Map<string, ServiceStatus>();
  private listeners = new Set<Listener>();

  upsert(def: ServiceDefinition): void {
    this.services.set(def.id, def);
    if (!this.status.has(def.id)) this.status.set(def.id, { state: "disconnected" });
    this.emit();
  }

  remove(id: string): void {
    this.services.delete(id);
    this.status.delete(id);
    this.emit();
  }

  get(id: string) {
    return this.services.get(id);
  }

  list(): ServiceDefinition[] {
    return [...this.services.values()];
  }

  setStatus(id: string, status: ServiceStatus): void {
    this.status.set(id, { ...status, lastCheckedAt: new Date().toISOString() });
    this.emit();
  }

  getStatus(id: string): ServiceStatus {
    return this.status.get(id) ?? { state: "disconnected" };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}
