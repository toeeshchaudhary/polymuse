/**
 * Generates examples/*.json so the demo graphs stay valid against the schema.
 *   tsx scripts/build-examples.ts
 */
import { writeFileSync, readFileSync } from "node:fs";
import { parseWorkflowDocument, type WorkflowDocument, type WorkflowEdge, type WorkflowNode, type WorkflowValue } from "@polymuse/core";

const T = "2026-12-05T09:00:00.000Z";
const dataset = JSON.parse(readFileSync("examples/datasets/transactions.json", "utf8")) as number[];

const PY = "svc-python";
const TS = "svc-typescript";
const GRAFT = "svc-transforms-graft";
const N = "polymuse.native";

function build(id: string, name: string, description: string, spec: {
  nodes: [string, string, number, number, Record<string, WorkflowValue>?, string?][];
  edges: [string, string, string, string[]?][];
  services: WorkflowDocument["services"];
}): WorkflowDocument {
  const nodes: WorkflowNode[] = spec.nodes.map(([nid, fn, x, y, parameters = {}, label]) => ({
    id: nid,
    functionId: fn,
    label,
    position: { x, y },
    parameters,
    config: {}
  }));
  const edges: WorkflowEdge[] = spec.edges.map(([s, t, param, propertyPath], i) => ({
    id: `e${i + 1}`,
    sourceNodeId: s,
    sourceOutput: "result",
    targetNodeId: t,
    targetParameter: param,
    ...(propertyPath ? { propertyPath } : {})
  }));
  const doc: WorkflowDocument = {
    schemaVersion: 1,
    id,
    name,
    description,
    services: spec.services,
    nodes,
    edges,
    viewport: { x: 40, y: 40, zoom: 0.7 },
    createdAt: T,
    updatedAt: T
  };
  const r = parseWorkflowDocument(doc);
  if (!r.ok) throw new Error(r.issues.join("\n"));
  return doc;
}

const svc = (id: string, name: string, language: "python" | "typescript", integration: "mcp" | "graft", endpoint?: string) => ({
  id,
  name,
  language,
  integration,
  ...(endpoint ? { endpoint } : {}),
  enabled: true,
  createdAt: T,
  updatedAt: T
});

const services = [
  svc(PY, "Python Analytics", "python", "mcp", "http://localhost:8101/mcp"),
  svc(TS, "TypeScript Transforms", "typescript", "mcp", "http://localhost:8102/mcp"),
  svc(GRAFT, "Transformations (Graft)", "typescript", "graft")
];

const transaction = build(
  "wf_transaction_analysis",
  "transaction-analysis",
  "Python (MCP) statistics → TypeScript (generated Graft) risk scoring → TypeScript (MCP) report. Outliers are a statistical signal, not proof of fraud.",
  {
    services,
    nodes: [
      ["values", `${N}::array_input`, 0, 260, { value: dataset }, "Transaction Values"],
      ["avg", `${PY}::calculate_average`, 380, 0],
      ["outliers", `${PY}::detect_outliers`, 380, 200, { threshold: 2 }],
      ["sum", `${PY}::calculate_sum`, 380, 420],
      ["count_all", `${N}::array_length`, 380, 600, {}, "Transaction Count"],
      ["count_out", `${N}::array_length`, 760, 240, {}, "Anomaly Count"],
      ["risk", `${GRAFT}::calculateRiskScore`, 1120, 300],
      ["level", `${GRAFT}::classifyRisk`, 1480, 220],
      ["verdict", `${GRAFT}::generateRiskReport`, 1840, 300],
      ["summary", `${TS}::generateSummary`, 1120, 40],
      ["risk_out", `${N}::text_output`, 2200, 300, {}, "Risk Output"],
      ["report_out", `${N}::text_output`, 1480, 0, {}, "Report Output"],
      ["chart", `${N}::chart_output`, 760, 520, {}, "Anomaly Chart"]
    ],
    edges: [
      ["values", "avg", "numbers"],
      ["values", "outliers", "numbers"],
      ["values", "sum", "numbers"],
      ["values", "count_all", "array"],
      ["outliers", "count_out", "array"],
      ["count_out", "risk", "anomalyCount"],
      ["count_all", "risk", "transactionCount"],
      ["risk", "level", "score"],
      ["level", "verdict", "level"],
      ["risk", "verdict", "score"],
      ["sum", "summary", "total"],
      ["avg", "summary", "average"],
      ["count_out", "summary", "anomalyCount"],
      ["verdict", "risk_out", "value"],
      ["summary", "report_out", "value"],
      ["values", "chart", "value"],
      ["outliers", "chart", "highlight"]
    ]
  }
);

const stats = build(
  "wf_statistics_pipeline",
  "statistics-pipeline",
  "Minimal two-language chain: Python statistics feeding TypeScript formatting, all over MCP.",
  {
    services: services.slice(0, 2),
    nodes: [
      ["values", `${N}::array_input`, 0, 120, { value: [100, 200, 300, 400, 1000] }, "Values"],
      ["avg", `${PY}::calculate_average`, 340, 0],
      ["std", `${PY}::calculate_stddev`, 340, 220],
      ["fmt", `${TS}::formatCurrency`, 680, 0, { currency: "INR" }],
      ["norm", `${PY}::normalize_values`, 680, 220],
      ["out", `${N}::text_output`, 1020, 0, {}, "Average (formatted)"],
      ["table", `${N}::json_output`, 1020, 220, {}, "Normalised"]
    ],
    edges: [
      ["values", "avg", "numbers"],
      ["values", "std", "numbers"],
      ["values", "norm", "numbers"],
      ["avg", "fmt", "amount"],
      ["fmt", "out", "value"],
      ["norm", "table", "value"]
    ]
  }
);

for (const d of [transaction, stats]) {
  writeFileSync(`examples/${d.name}.json`, JSON.stringify(d, null, 2) + "\n");
  console.log(`examples/${d.name}.json  ${d.nodes.length} nodes, ${d.edges.length} edges`);
}
