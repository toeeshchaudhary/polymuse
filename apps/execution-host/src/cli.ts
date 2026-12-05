/**
 * Run a saved Polymuse workflow from the terminal. No browser, no LLM.
 *
 *   pnpm run-workflow examples/transaction-analysis.json [--graft-config path] [--mcp svc-python=http://…]
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseWorkflowDocument, type ExecutionEvent } from "@polymuse/core";
import { nativeId } from "@polymuse/integrations";
import { runHeadless } from "./runtime";

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith("--") && !argv[argv.indexOf(a) - 1]?.startsWith("--"));
if (!file) {
  console.error("usage: run-workflow <workflow.json> [--graft-config file] [--mcp serviceId=url ...]");
  process.exit(2);
}
const flag = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const endpoints: Record<string, string> = {};
argv.forEach((a, i) => {
  if (a === "--mcp") {
    const [k, ...v] = argv[i + 1].split("=");
    endpoints[k] = v.join("=");
  }
});

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const graftConfig = flag("--graft-config") ?? process.env.POLYMUSE_GRAFT_CONFIG ?? path.join(appDir, "graft.config.json");

const parsed = parseWorkflowDocument(JSON.parse(readFileSync(path.resolve(process.cwd(), file), "utf8")));
if (!parsed.ok) {
  console.error(parsed.issues.join("\n"));
  process.exit(2);
}
const doc = parsed.document;

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const color = { info: "", debug: "\x1b[2m", success: "\x1b[32m", warn: "\x1b[33m", error: "\x1b[31m" } as const;
const print = (e: ExecutionEvent) => {
  if (e.type !== "log") return;
  const time = e.at.slice(11, 23);
  console.log(`${dim(`[${time}]`)} ${color[e.level]}${e.language ? `${e.language.padEnd(7)}` : ""}${e.message}\x1b[0m`);
};

console.log(`\n◈ POLYMUSE  ${doc.name}\n`);
const run = await runHeadless(doc, { graftConfig: path.resolve(graftConfig), baseDir: appDir, endpoints, onEvent: print });

const outputs = doc.nodes.filter((n) => [nativeId("text_output"), nativeId("json_output"), nativeId("table_output"), nativeId("chart_output")].includes(n.functionId));
if (outputs.length) console.log("");
for (const n of outputs) {
  const r = run.results.find((x) => x.nodeId === n.id);
  console.log(`── ${n.label ?? n.id} ${"─".repeat(Math.max(0, 50 - (n.label ?? n.id).length))}`);
  console.log(r?.status === "success" ? (typeof r.output === "string" ? r.output : JSON.stringify(r.output)) : `(${r?.status ?? "not run"}${r?.error ? `: ${r.error.message}` : ""})`);
}
process.exit(run.status === "success" ? 0 : 1);
