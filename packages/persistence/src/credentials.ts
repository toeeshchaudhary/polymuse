// Credentials live outside workspaces, keyed by an opaque reference (PRD §11.4).
// Stored in localStorage on this machine only; never exported, never sent to an LLM.

const KEY = "polymuse.credentials.v1";

export interface Credential {
  headers: Record<string, string>;
}

function read(): Record<string, Credential> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export const credentialStore = {
  get(ref: string | undefined): Credential | undefined {
    return ref ? read()[ref] : undefined;
  },
  set(ref: string, cred: Credential) {
    const all = read();
    all[ref] = cred;
    globalThis.localStorage?.setItem(KEY, JSON.stringify(all));
  },
  delete(ref: string) {
    const all = read();
    delete all[ref];
    globalThis.localStorage?.setItem(KEY, JSON.stringify(all));
  }
};

/** Mask secrets for display/logging. */
export function redact(value: string): string {
  return value.length <= 6 ? "••••" : `${value.slice(0, 3)}••••${value.slice(-2)}`;
}
