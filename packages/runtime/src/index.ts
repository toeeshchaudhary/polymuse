/**
 * @polymuse/runtime — the project lifecycle without Electron.
 *
 * The desktop IDE and the deploy server both use this: language builds, one Graftcode
 * Gateway per module, full-stack app processes, and workflows served over HTTP.
 */
export * from "./languages";
export * from "./node-declarations";
export * from "./gg";
export * from "./project-like";
export * from "./gateways";
export * from "./apps";
export * from "./workflow-api";
export * from "./runner";
export * from "./system";
export * from "./clients";
export * from "./app-scan";
export * from "./project-runtime";
export * from "./folder-project";
