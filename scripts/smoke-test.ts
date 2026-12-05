/**
 * Graftcode compatibility spike (PRD §21.4). Run BEFORE trusting the editor.
 *
 *   TypeScript script → Python via Graftcode MCP → number → TypeScript via generated Graft → expected result
 *
 *   pnpm smoke
 *   POLYMUSE_PYTHON_MCP_URL=http://localhost:8101/mcp POLYMUSE_NODEJS_MCP_URL=http://localhost:8102/mcp \
 *   POLYMUSE_GRAFT_CONFIG=apps/execution-host/graft.config.json pnpm smoke
 */
import path from "node:path";
import { existsSync } from "node:fs";
import { nameKey, type ServiceDefinition } from "@polymuse/core";
import { McpConnection, discoverMcpFunctions, encodeToolArguments, normalizeToolResult } from "@polymuse/integrations";
import { GraftManager } from "../apps/execution-host/src/grafts";

const PY = process.env.POLYMUSE_PYTHON_MCP_URL ?? "http://localhost:8101/mcp";
const NODE = process.env.POLYMUSE_NODEJS_MCP_URL ?? "http://localhost:8102/mcp";
const real = path.resolve("apps/execution-host/graft.config.json");
const GRAFT_CONFIG = process.env.POLYMUSE_GRAFT_CONFIG ?? (existsSync(real) ? real : path.resolve("apps/execution-host/graft.config.dev.json"));

let failures = 0;
const ok = (msg: string) => console.log(`  \x1b[32m✓\x1b[0m ${msg}`);
const bad = (msg: string) => {
  failures++;
  console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
};
const svc = (id: string, language: ServiceDefinition["language"], endpoint: string): ServiceDefinition => ({
  id,
  name: id,
  language,
  integration: "mcp",
  endpoint,
  enabled: true,
  createdAt: "",
  updatedAt: ""
});

async function mcpCall(url: string, language: ServiceDefinition["language"], fn: string, args: Record<string, unknown>) {
  const conn = await McpConnection.connect(url);
  try {
    const { functions } = await discoverMcpFunctions(conn, svc("s", language, url));
    ok(`${url}  connected via ${conn.transport}, discovered ${functions.length} functions (${functions.map((f) => f.remoteName).join(", ")})`);
    const def = functions.find((f) => nameKey(f.remoteName) === nameKey(fn));
    if (!def) throw new Error(`${fn} not exposed`);
    const raw = await conn.callTool(def.remoteName, encodeToolArguments(def, args as never));
    return normalizeToolResult(raw, def);
  } finally {
    await conn.close();
  }
}

console.log("\n◈ POLYMUSE smoke test\n");

let average: number | undefined;
try {
  const v = await mcpCall(PY, "python", "calculate_average", { numbers: [100, 200, 300] });
  if (v === 200) ok(`Python calculate_average([100,200,300]) = ${v}`);
  else bad(`Python calculate_average returned ${JSON.stringify(v)}, expected 200`);
  average = Number(v);
} catch (e) {
  bad(`Python via MCP: ${e instanceof Error ? e.message : e}`);
}

try {
  const grafts = new GraftManager(GRAFT_CONFIG, path.resolve("apps/execution-host"));
  await grafts.load();
  const g = grafts.services()[0];
  if (!g) throw new Error(`no grafts in ${GRAFT_CONFIG}`);
  if (!g.available) throw new Error(`${g.package}: ${g.error}`);
  console.log(`    graft config: ${path.relative(process.cwd(), GRAFT_CONFIG)}${GRAFT_CONFIG.endsWith(".dev.json") ? "  (DEV STAND-IN, not a real Graft)" : ""}`);
  const score = (await grafts.invoke(g.serviceId, "calculateRiskScore", [(average ?? 200) / 100, 8])) as number;
  const level = await grafts.invoke(g.serviceId, "classifyRisk", [score]);
  if (score === 25 && level === "HIGH") ok(`Graft calculateRiskScore(2, 8) = ${score} → classifyRisk = ${level}`);
  else bad(`Graft returned ${score} / ${level}, expected 25 / HIGH`);
} catch (e) {
  bad(`TypeScript via Graft: ${e instanceof Error ? e.message : e}`);
}

try {
  const v = await mcpCall(NODE, "typescript", "formatCurrency", { amount: average ?? 200, currency: "INR" });
  if (v === "₹200.00") ok(`TypeScript formatCurrency(200, INR) = ${v}`);
  else bad(`TypeScript formatCurrency returned ${JSON.stringify(v)}`);
} catch (e) {
  bad(`TypeScript via MCP: ${e instanceof Error ? e.message : e}`);
}

console.log(failures ? `\n\x1b[31m${failures} check(s) failed\x1b[0m\n` : "\n\x1b[32mall checks passed\x1b[0m\n");
process.exit(failures ? 1 : 0);
