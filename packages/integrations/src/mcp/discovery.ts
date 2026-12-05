import type { FunctionDefinition, ServiceDefinition } from "@polymuse/core";
import type { McpSession } from "./client";
import { toolToFunction } from "./normalization";

export interface DiscoveryResult {
  functions: FunctionDefinition[];
  skipped: { name: string; reason: string }[];
}

/** tools/list → normalised FunctionDefinitions (PRD §13.1). */
export async function discoverMcpFunctions(
  session: McpSession,
  service: ServiceDefinition,
  allowlist?: string[]
): Promise<DiscoveryResult> {
  const tools = await session.listTools();
  const allow = allowlist?.length ? new Set(allowlist) : undefined;
  const functions: FunctionDefinition[] = [];
  const skipped: DiscoveryResult["skipped"] = [];
  for (const tool of tools) {
    if (allow && !allow.has(tool.name)) {
      skipped.push({ name: tool.name, reason: "not in allowlist" });
      continue;
    }
    try {
      functions.push(toolToFunction(tool, service));
    } catch (e) {
      skipped.push({ name: tool.name, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  functions.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { functions, skipped };
}
