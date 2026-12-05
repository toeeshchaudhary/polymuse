import type { PolymuseDesktopApi } from "@polymuse/ide-protocol";

/** The Electron bridge, or undefined when the editor runs in a plain browser. */
export const desktop: PolymuseDesktopApi | undefined = typeof window !== "undefined" ? window.polymuse : undefined;
export const isDesktop = !!desktop;

/** Project service id for a module's Gateway. Stable across ports and restarts. */
export const moduleServiceId = (module: string) => `mod:${module}`;
export const moduleOfService = (serviceId: string) => (serviceId.startsWith("mod:") ? serviceId.slice(4) : undefined);
