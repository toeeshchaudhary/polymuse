// Muse end-to-end smoke: a scripted OpenAI-compatible mock model drives the real agent loop
// against real Graftcode Gateways. Free, deterministic, no API key needed.
//   node scripts/muse-smoke.mjs        (needs gg; editor + desktop built)
// Checks: settings + key storage, the connection test, streamed tool calls (arguments split
// across chunks), create_module → check_module → call_function on real gg, the changes card,
// Undo turn, and the panel UI. Screenshots land in .gg-run/muse-smoke/.
import { _electron as electron } from "@playwright/test";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const out = path.resolve(appDir, "..", "..", ".gg-run", "muse-smoke");
const project = path.join(out, "Sample");
const userData = path.join(out, "user-data");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(appDir, "resources", "sample"), project, { recursive: true });

// ---- mock model ----
const requests = [];
const script = [
  { tool: "project_info", args: {} },
  // A failing call: its error row must wrap and keep the full message in its detail.
  { tool: "edit_file", args: { path: "modules/python-analytics/analytics.py", old_string: "this text is not in the file at all, so the edit fails with a long explanation", new_string: "x" } },
  { tool: "create_module", args: { name: "muse-smoke", language: "python" } },
  { tool: "check_module", args: { module: "muse-smoke" } },
  { tool: "call_function", args: { module: "muse-smoke", function: "scale", arguments: { values: [1, 2, 3], factor: 2 } } },
  {
    tool: "save_workflow",
    args: {
      name: "Muse Smoke",
      description: "Doubles a list of numbers.",
      nodes: [
        { id: "numbers", kind: "input", label: "Numbers", type: "list", value: [1, 2, 3] },
        { id: "double", kind: "function", label: "Double them", function: "muse-smoke.scale", inputs: { factor: 2 } },
        { id: "show", kind: "output", label: "Result", type: "json" }
      ],
      connections: [
        { from: "numbers", to: "double.values" },
        { from: "double", to: "show" }
      ],
      app: { title: "Doubler", description: "Type numbers, get them doubled.", inputs: ["numbers"], outputs: ["show"] }
    }
  },
  { tool: "run_workflow", args: { name: "muse-smoke" } },
  { tool: "open_app", args: { name: "muse-smoke" } },
  { text: process.env.MUSE_FINAL ?? "Built module muse-smoke. scale([1, 2, 3], 2) returned [2, 4, 6]." }
];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const j = JSON.parse(body || "{}");
    requests.push({ auth: req.headers.authorization, j });
    if (!j.stream) {
      // connection test
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "ping", arguments: '{"word":"hello"}' } }] }, finish_reason: "tool_calls" }] }));
      return;
    }
    const step = j.messages.filter((m) => m.role === "assistant").length;
    const s = script[Math.min(step, script.length - 1)];
    res.setHeader("content-type", "text/event-stream");
    const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (s.text) {
      for (const w of s.text.split(" ")) send({ choices: [{ delta: { content: w + " " } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    } else {
      send({ choices: [{ delta: { content: `Step ${step + 1}. ` } }] });
      const a = JSON.stringify(s.args);
      const mid = Math.floor(a.length / 2);
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${step}`, type: "function", function: { name: s.tool, arguments: a.slice(0, mid) } }] } }] });
      send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: a.slice(mid) } }] } }] });
      send({ choices: [{ delta: {}, finish_reason: "tool_calls" }] });
    }
    if (j.stream_options?.include_usage) send({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 50 } });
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

// POLYMUSE_EXE=path/to/Polymuse.exe tests a packaged build instead of the dev tree.
const exe = process.env.POLYMUSE_EXE;
const app = await electron.launch(
  exe ? { executablePath: exe, args: [`--user-data-dir=${userData}`], timeout: 60_000 } : { args: [appDir, `--user-data-dir=${userData}`], cwd: appDir, timeout: 60_000 }
);
app.process().stderr?.on("data", (d) => process.stdout.write(`[main!] ${d}`));
const win = await app.firstWindow();
win.on("pageerror", (e) => console.log(`[renderer:pageerror] ${e.message}`));
const shot = (n) => win.screenshot({ path: path.join(out, `${n}.png`) });

try {
  await win.getByRole("heading", { name: "Polymuse" }).waitFor({ timeout: 30_000 });
  check(await win.getByText("Describe what you want").isVisible(), "Welcome shows the Muse prompt");

  const s = await win.evaluate((u) => window.polymuse.muse.saveSettings({ preset: "custom", baseUrl: u, model: "mock-model", apiKey: "sk-test-1234", autonomy: "auto" }), baseUrl);
  check(s.hasKey && s.keyHint === "1234", "key saved encrypted, hint shown");
  check(!readFileSync(path.join(userData, "muse.json"), "utf8").includes("sk-test-1234"), "key is not stored in plain text");
  const t = await win.evaluate(() => window.polymuse.muse.test());
  check(t.ok, `connection test: ${t.detail}`);
  check(requests[0]?.auth === "Bearer sk-test-1234", "requests carry the bearer key");

  await win.evaluate((p) => window.polymuse.project.open(p), project);
  await win.getByRole("navigation", { name: "Views" }).waitFor({ timeout: 30_000 });
  await win.keyboard.press("Control+Shift+A");
  await win.getByRole("textbox", { name: "Message Muse" }).waitFor({ timeout: 10_000 });
  await shot("01-panel-empty");

  const t0 = Date.now();
  await win.getByRole("textbox", { name: "Message Muse" }).fill("Make a Python module with a scale function and test it.");
  await win.keyboard.press("Enter");
  await win.waitForTimeout(1000);
  let inserted = 0, itemsIn = 0;
  while (Date.now() - t0 < 420_000 && (await win.evaluate(() => window.polymuse.muse.history())).busy) {
    inserted = Math.max(inserted, await win.locator(".react-flow__node.pm-node-in").count());
    itemsIn = Math.max(itemsIn, await win.locator(".pm-item-in").count());
    await win.waitForTimeout(150);
  }
  const h = await win.evaluate(() => window.polymuse.muse.history());
  console.log(`turn finished in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  for (const i of h.items) console.log(`  ${i.kind}${i.status ? `/${i.status}` : ""}: ${i.title ?? i.text ?? i.message ?? (i.files ?? []).join(", ")}`);
  const failedEdit = h.items.find((i) => i.kind === "tool" && i.name === "edit_file");
  check(failedEdit?.status === "error" && !failedEdit.title.includes("\n") && /Read the file again/.test(failedEdit.detail ?? failedEdit.title), "failed call: full error shown, title on one logical line");
  const tools = h.items.filter((i) => i.kind === "tool" && i !== failedEdit);
  check(tools.length === 7 && tools.every((x) => x.status === "ok"), "7 tool calls, all ok (args reassembled from split chunks)");
  const wfPath = path.join(project, "workflows", "muse-smoke.polymuse.json");
  check(existsSync(wfPath), "save_workflow wrote workflows/muse-smoke.polymuse.json");
  const run = tools.find((x) => x.name === "run_workflow");
  check(!!run && /succeeded/.test(run.title) && /2,4,6/.test((run.detail ?? "").replace(/[\s\\]/g, "")), `run_workflow on real gg: ${run?.title} | ${run?.detail?.replace(/\n/g, " / ")}`);
  check(h.usage.promptTokens === 9000 && h.usage.completionTokens === 450 && !h.usage.estimated, `usage reported by provider: ${JSON.stringify(h.usage)}`);
  const call = tools.find((x) => x.name === "call_function");
  check(!!call && /\[2,4,6\]/.test(call.title.replace(/\s/g, "")), `call_function on real gg: ${call?.title}`);
  const changes = h.items.find((i) => i.kind === "changes");
  check(!!changes && changes.files.some((f) => f.startsWith("modules/muse-smoke/")), "changes card lists the new module files");
  check(h.items.some((i) => i.kind === "assistant" && /Built module/.test(i.text)), "final answer streamed");
  const toolMsgs = requests.at(-1).j.messages.filter((m) => m.role === "tool");
  check(toolMsgs.length === 8,"every tool result went back to the model");
  await win.waitForTimeout(1500);
  check(inserted === 3, `saving a workflow plays the insertion animation on its ${inserted} blocks`);
  check(itemsIn > 5, `transcript rows ease in (${itemsIn} animated rows)`);
  check(JSON.parse(readFileSync(wfPath, "utf8")).app?.title === "Doubler", "the app block is saved in the workflow file");
  check(await win.getByRole("heading", { name: "Doubler" }).isVisible().catch(() => false), "open_app shows the workflow as an app");
  await win.getByText(/Done in/).first().waitFor({ timeout: 30_000 }).catch(() => {});
  const appText = (await win.locator('[aria-label="Doubler app"]').innerText().catch(() => "")).replace(/\s/g, "");
  check(/2.*4.*6/.test(appText.split("Results")[1] ?? ""), `the app ran and shows the result: ${appText.slice(-80)}`);
  await shot("02a-app");
  await win.getByRole("button", { name: "Edit workflow" }).click();
  await win.waitForTimeout(600);
  check(await win.getByText("Double them").first().isVisible().catch(() => false), "Edit workflow shows the blocks on the canvas");
  check(await win.getByText(/tokens$/).first().isVisible().catch(() => false), "token count shown in the composer");
  await shot("02-panel-turn");
  await win.waitForTimeout(300);

  await win.getByRole("button", { name: "Review" }).click();
  await win.getByRole("heading", { name: "Review Muse's changes" }).waitFor({ timeout: 10_000 });
  await win.waitForTimeout(1500);
  const diffFiles = await win.evaluate((turn) => window.polymuse.muse.diff(turn), changes.turn);
  check(diffFiles.some((f) => f.path === "workflows/muse-smoke.polymuse.json" && f.before === null && f.after), "review lists the new workflow file");
  check((await win.locator(".monaco-diff-editor").count()) > 0, "review renders a Monaco diff");
  await shot("03-review");
  await win.getByRole("button", { name: "Close review" }).click();

  await win.getByRole("button", { name: "Full-window Muse" }).click();
  await win.waitForTimeout(600);
  check(await win.getByRole("button", { name: /Show the IDE/ }).isVisible(), "full-window Muse mode");
  await shot("04-focus");
  await win.getByRole("button", { name: /Show the IDE/ }).click();
  await win.waitForTimeout(400);

  await win.getByRole("button", { name: "Undo turn" }).click();
  await win.waitForTimeout(1500);
  const manifest = JSON.parse(readFileSync(path.join(project, "polymuse.json"), "utf8"));
  check(!manifest.modules.some((m) => m.name === "muse-smoke"), "Undo turn restored polymuse.json");
  check(!existsSync(path.join(project, "modules", "muse-smoke", "muse_smoke.py")), "Undo turn removed the module files");
  check(!existsSync(wfPath), "Undo turn removed the workflow");
  await shot("05-undone");

  // Session history: the conversation is saved, a new one starts empty, the old one reopens intact.
  const before = await win.evaluate(() => window.polymuse.muse.history());
  const st = await win.evaluate(() => window.polymuse.muse.settings());
  check(st.maxSteps === 150 && st.turnTokenBudget === 6_000_000, `default limits: ${st.maxSteps} steps, ${st.turnTokenBudget} tokens per message`);
  const saved = await win.evaluate(() => window.polymuse.muse.saveSettings({ maxSteps: 2, turnTokenBudget: 1 }));
  check(saved.maxSteps === 5 && saved.turnTokenBudget === 100_000, "limits are clamped to sane minimums");
  await win.evaluate(() => window.polymuse.muse.saveSettings({ maxSteps: 150, turnTokenBudget: 6_000_000 }));
  await win.getByRole("button", { name: "New conversation" }).click();
  await win.waitForTimeout(600);
  check((await win.evaluate(() => window.polymuse.muse.history())).items.length === 0, "New conversation starts empty");
  check(await win.getByText("Pick up where you left off").isVisible().catch(() => false), "empty chat offers recent conversations");
  await win.getByRole("button", { name: "Conversation history" }).click();
  const row = win.getByRole("button", { name: /Make a Python module/ }).first();
  await row.waitFor({ timeout: 5000 });
  await shot("06-history");
  await row.click();
  await win.waitForTimeout(800);
  const after = await win.evaluate(() => window.polymuse.muse.history());
  check(after.sessionId === before.sessionId && after.items.length === before.items.length, `reopened conversation has all ${before.items.length} items`);
  check(after.usage.promptTokens === before.usage.promptTokens, "token count comes back with the conversation");
  check(await win.getByText("Created Python module").first().isVisible().catch(() => false), "reopened transcript is on screen");
  const list = await win.evaluate(() => window.polymuse.muse.sessions());
  check(list.length === 1 && list[0].messages >= 1, `one saved conversation (${list.length})`);
  check(readdirSync(path.join(userData, "muse-sessions")).length === 1 && !existsSync(path.join(project, "muse-sessions")), "saved in app data, not in the project");
  await win.evaluate((id) => window.polymuse.muse.deleteSession(id), list[0].id);
  check((await win.evaluate(() => window.polymuse.muse.sessions())).length === 0, "delete removes it");
} catch (e) {
  failed = true;
  console.log("FAIL  exception:", e);
  await shot("99-error").catch(() => {});
} finally {
  await app.close().catch(() => {});
  server.close();
}
console.log(failed ? "\nMUSE SMOKE FAILED" : "\nMUSE SMOKE OK");
process.exit(failed ? 1 : 0);
