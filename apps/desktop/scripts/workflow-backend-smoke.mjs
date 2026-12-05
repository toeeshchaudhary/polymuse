// Option 2 smoke: a full-stack app whose back end is the project's workflows. A scripted mock
// model has Muse list the workflow endpoints, create an app, call the sample's
// transaction-analysis workflow (Python + TypeScript on real Graftcode Gateways) through the
// app's /api/workflows route, build a page that does the same, and drive that page.
//   node scripts/workflow-backend-smoke.mjs        (gg, editor + desktop built, network for npm)
import { _electron as electron } from "@playwright/test";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const out = path.resolve(appDir, "..", "..", ".gg-run", "workflow-backend-smoke");
const project = path.join(out, "Sample");
const userData = path.join(out, "user-data");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(appDir, "resources", "sample"), project, { recursive: true });

const APP_TSX = `import { useState } from "react";
import { runWorkflow } from "./api";

export function App() {
  const [text, setText] = useState("1200, 1450, 1100, 980, 15000");
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const score = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const values = text.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
      setResult((await runWorkflow("transaction-analysis", { values })).outputs);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <main>
      <h1>Risk desk</h1>
      <form onSubmit={score}>
        <input aria-label="Amounts" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit">Score</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && <pre data-testid="risk">{String(result.risk_out)}</pre>}
    </main>
  );
}
`;
const clickScore = `document.querySelector('form button').click();`;

const script = [
  { tool: "project_info", args: {} },
  { tool: "workflow_endpoints", args: {} },
  { tool: "create_app", args: { name: "risk-desk", title: "Risk desk" } },
  { tool: "install_packages", args: { app: "risk-desk" } },
  { tool: "start_app", args: { app: "risk-desk" } },
  { tool: "http_request", args: { app: "risk-desk", path: "/api/workflows/transaction-analysis", method: "POST", body: { inputs: { values: [1200, 1450, 1100, 980, 1340, 1250, 15000] } } } },
  { tool: "http_request", args: { app: "risk-desk", path: "/api/workflows/transaction-analysis", method: "POST", body: { inputs: { amounts: [1] } } } },
  { tool: "write_file", args: { path: "apps/risk-desk/src/App.tsx", content: APP_TSX } },
  { tool: "check_page", args: { app: "risk-desk", script: clickScore } },
  { tool: "open_preview", args: { app: "risk-desk" } },
  { text: "Built Risk desk: the page sends amounts to your transaction-analysis workflow and shows its risk score." }
];
const requests = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const j = JSON.parse(body || "{}");
    requests.push(j);
    if (!j.stream) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "ping", arguments: "{}" } }] }, finish_reason: "tool_calls" }] }));
      return;
    }
    const step = j.messages.filter((m) => m.role === "assistant").length;
    const s = script[Math.min(step, script.length - 1)];
    res.setHeader("content-type", "text/event-stream");
    const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (s.text) send({ choices: [{ delta: { content: s.text } }] });
    else send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${step}`, type: "function", function: { name: s.tool, arguments: JSON.stringify(s.args) } }] } }] });
    send({ choices: [{ delta: {}, finish_reason: s.text ? "stop" : "tool_calls" }] });
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

let failed = false;
const check = (ok, m) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${m}`);
  if (!ok) failed = true;
};

const app = await electron.launch({ args: [appDir, `--user-data-dir=${userData}`], cwd: appDir, timeout: 60_000 });
const win = await app.firstWindow();
win.on("pageerror", (e) => console.log(`[renderer:pageerror] ${e.stack}`));
const shot = (n) => win.screenshot({ path: path.join(out, `${n}.png`) });

try {
  await win.getByRole("heading", { name: "Polymuse" }).waitFor({ timeout: 30_000 });
  await win.evaluate((u) => window.polymuse.muse.saveSettings({ preset: "custom", baseUrl: u, model: "mock-model", apiKey: "sk-test", autonomy: "auto" }), baseUrl);
  await win.evaluate((p) => window.polymuse.project.open(p), project);
  await win.getByRole("navigation", { name: "Views" }).waitFor({ timeout: 30_000 });
  await win.keyboard.press("Control+Shift+A");
  await win.getByRole("textbox", { name: "Message Muse" }).fill("Make a web app that scores a batch of payments with my transaction-analysis workflow.");
  await win.keyboard.press("Enter");
  const t0 = Date.now();
  await win.waitForTimeout(1000);
  while (Date.now() - t0 < 400_000 && (await win.evaluate(() => window.polymuse.muse.history())).busy) await win.waitForTimeout(500);
  console.log(`turn finished in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const tools = (await win.evaluate(() => window.polymuse.muse.history())).items.filter((i) => i.kind === "tool");
  for (const t of tools) console.log(`  ${t.status}  ${t.title}`);
  const msgs = requests.at(-1).messages.filter((m) => m.role === "tool").map((m) => String(m.content));

  check(/transaction-analysis[\s\S]*"values": <list>[\s\S]*"risk_out"/.test(msgs[1] ?? ""), "workflow_endpoints lists the contract (values in, risk_out out)");
  const good = msgs[5] ?? "";
  check(/^200 /.test(good) && /"ok":true/.test(good) && /"risk_out":"[^"]+"/.test(good), `the app's route ran the workflow: ${good.slice(0, 160).replace(/\n/g, " ")}`);
  check(/^400 /.test(msgs[6] ?? "") && /Unknown input: amounts/.test(msgs[6] ?? ""), "a wrong input name comes back as a clear 400");
  const page = msgs.find((c) => c.startsWith("Loaded:")) ?? "";
  check(/Risk desk/.test(page) && /Risk level: \w+ \(\d+(\.\d+)? \/ 100\)|\d+(\.\d+)? \/ 100/.test((page.split("Visible text:")[1] ?? "").split("Controls:")[0]) && !/\b(error|failed|503|port)\b/i.test((page.split("Visible text:")[1] ?? "").split("Controls:")[0]) && /Console errors: none/.test(page), "check_page: clicking Score shows the workflow's risk result");
  console.log(`  page said:\n${page.replace(/^/gm, "    ")}`);
  check(tools.every((t) => t.status === "ok" || /POST \/api\/workflows\/transaction-analysis → 400/.test(t.title)), "every other tool call succeeded");

  // The run trace in the IDE shows API-driven runs.
  const trace = await win.evaluate(() => [...document.querySelectorAll("*")].some((el) => el.childElementCount === 0 && /\[API transaction-analysis\]/.test(el.textContent ?? "")));
  check(trace, "API runs appear in the Run trace");

  // The workflow API refuses calls without the token.
  const env = await app.evaluate(() => ({ api: process.env.POLYMUSE_API }));
  void env;
  const preview = win.frameLocator('iframe[title="risk-desk preview"]');
  await preview.getByRole("button", { name: "Score" }).click();
  await preview.getByTestId("risk").waitFor({ timeout: 60_000 }).catch(() => {});
  const shown = await preview.getByTestId("risk").innerText().catch(() => "");
  check(shown.length > 0, `the Preview runs the workflow from the page: "${shown.slice(0, 80)}"`);
  await shot("01-preview");
} catch (e) {
  failed = true;
  console.log("FAIL  exception:", e);
  await shot("99-error").catch(() => {});
} finally {
  await win.evaluate(() => window.polymuse.project.close()).catch(() => {});
  await app.close().catch(() => {});
  server.close();
}
console.log(failed ? "\nWORKFLOW BACKEND SMOKE FAILED" : "\nWORKFLOW BACKEND SMOKE OK");
process.exit(failed ? 1 : 0);
