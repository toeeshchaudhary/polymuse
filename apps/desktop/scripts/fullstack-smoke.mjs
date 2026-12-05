// Full-stack app smoke: a scripted mock model drives Muse to scaffold a React + Express + SQLite
// app, npm install it, run it, call its API, edit the server (hot reload), drive the page in a
// hidden browser and open the Preview tab. Then the Preview tab's Stop/Run and project close
// are checked to really stop the server. Needs network for npm install (~15 s).
//   node scripts/fullstack-smoke.mjs        (editor + desktop built)
import { _electron as electron } from "@playwright/test";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const out = path.resolve(appDir, "..", "..", ".gg-run", "fullstack-smoke");
const project = path.join(out, "Sample");
const userData = path.join(out, "user-data");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(appDir, "resources", "sample"), project, { recursive: true });

const typeAndAdd = (text) =>
  `const i=document.querySelector('input[aria-label="New item"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(text)});i.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,100));document.querySelector('form button').click();`;

const script = [
  { tool: "project_info", args: {} },
  { tool: "create_app", args: { name: "notes", title: "Notes" } },
  { tool: "install_packages", args: { app: "notes" } },
  { tool: "start_app", args: { app: "notes" } },
  { tool: "http_request", args: { app: "notes", path: "/api/items", method: "POST", body: { text: "buy milk" } } },
  { tool: "http_request", args: { app: "notes", path: "/api/items" } },
  {
    tool: "edit_file",
    args: {
      path: "apps/notes/server/api.ts",
      old_string: 'api.get("/health", (_req, res) => {',
      new_string:
        'api.get("/stats", (_req, res) => {\n  res.json(db.prepare("SELECT COUNT(*) AS count FROM items").get());\n});\n\napi.get("/health", (_req, res) => {'
    }
  },
  { tool: "check_page", args: { app: "notes", script: typeAndAdd("walk the dog") } },
  { tool: "http_request", args: { app: "notes", path: "/api/stats" } },
  { tool: "open_preview", args: { app: "notes" } },
  { text: "Built a notes app in apps/notes and opened it in Preview." }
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
    if (s.text) {
      send({ choices: [{ delta: { content: s.text } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    } else {
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${step}`, type: "function", function: { name: s.tool, arguments: JSON.stringify(s.args) } }] } }] });
      send({ choices: [{ delta: {}, finish_reason: "tool_calls" }] });
    }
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
const answers = async (url) => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
};

const app = await electron.launch({ args: [appDir, `--user-data-dir=${userData}`], cwd: appDir, timeout: 60_000 });
app.process().stderr?.on("data", (d) => process.stdout.write(`[main!] ${d}`));
const win = await app.firstWindow();
win.on("pageerror", (e) => console.log(`[renderer:pageerror] ${e.stack}`));
const shot = (n) => win.screenshot({ path: path.join(out, `${n}.png`) });

try {
  await win.getByRole("heading", { name: "Polymuse" }).waitFor({ timeout: 30_000 });
  await win.evaluate((u) => window.polymuse.muse.saveSettings({ preset: "custom", baseUrl: u, model: "mock-model", apiKey: "sk-test", autonomy: "auto" }), baseUrl);
  await win.evaluate((p) => window.polymuse.project.open(p), project);
  await win.getByRole("navigation", { name: "Views" }).waitFor({ timeout: 30_000 });
  await win.keyboard.press("Control+Shift+A");
  await win.getByRole("textbox", { name: "Message Muse" }).fill("Build me a notes app with a database.");
  await win.keyboard.press("Enter");
  const t0 = Date.now();
  await win.waitForTimeout(1000);
  while (Date.now() - t0 < 300_000 && (await win.evaluate(() => window.polymuse.muse.history())).busy) await win.waitForTimeout(500);
  console.log(`turn finished in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const h = await win.evaluate(() => window.polymuse.muse.history());
  const tools = h.items.filter((i) => i.kind === "tool");
  for (const t of tools) console.log(`  ${t.status}  ${t.title}`);
  check(tools.length === 10 && tools.every((t) => t.status === "ok"), `10 tool calls, all ok`);

  const appRoot = path.join(project, "apps", "notes");
  check(existsSync(path.join(appRoot, "server", "api.ts")) && existsSync(path.join(appRoot, "node_modules", "vite")), "create_app + install_packages wrote and installed apps/notes");
  const byTitle = (re) => tools.find((t) => re.test(t.title));
  check(!!byTitle(/^notes running at http:\/\/localhost:\d+\/$/), `start_app: ${byTitle(/^notes /)?.title}`);
  check(!!byTitle(/^POST \/api\/items → 201$/), "POST /api/items → 201");
  const toolMsgs = requests.at(-1).messages.filter((m) => m.role === "tool").map((m) => String(m.content));
  check(toolMsgs.some((c) => /"text":"buy milk"/.test(c)), "GET /api/items returns the saved row");
  const page = toolMsgs.find((c) => c.startsWith("Loaded:"));
  console.log(`  check_page said:
${(page ?? "(none)").replace(/^/gm, "    ")}`);
  check(!!page && /walk the dog/.test(page) && /buy milk/.test(page) && /Console errors: none/.test(page), `check_page drove the form and saw both items`);
  check(toolMsgs.some((c) => /"count":2/.test(c)), "edited server route hot-reloaded: /api/stats → count 2");

  // The Preview tab shows the running app.
  await win.waitForTimeout(800);
  const state = await win.evaluate(() => window.polymuse.apps.list());
  const url = state.find((s) => s.app === "notes")?.url;
  check(await win.getByRole("tab", { name: /notes · Preview/ }).isVisible(), "Preview tab opened");
  const frame = win.frameLocator('iframe[title="notes preview"]');
  await frame.getByText("walk the dog").waitFor({ timeout: 20_000 }).catch(() => {});
  check(await frame.getByText("walk the dog").isVisible().catch(() => false), "the preview frame shows the app with its data");
  await shot("01-preview");

  await win.getByRole("button", { name: "Log" }).click();
  await win.waitForTimeout(300);
  check(await win.getByRole("log", { name: "notes log" }).getByText(/App running at/).first().isVisible(), "log drawer shows the dev server output");
  await shot("02-preview-log");

  await win.getByRole("button", { name: "Stop" }).click();
  await win.waitForTimeout(2500);
  check(!(await answers(url)), "Stop kills the dev server (port closed)");
  check(await win.getByText("notes isn't running").isVisible().catch(() => false), "Preview shows the stopped state");
  await shot("03-stopped");

  await win.getByLabel("notes preview").getByRole("button", { name: "Run", exact: true }).first().click();
  let url2 = null;
  for (let i = 0; i < 120 && !url2; i++) {
    const s = (await win.evaluate(() => window.polymuse.apps.list())).find((x) => x.app === "notes");
    if (s?.status === "running") url2 = s.url;
    else await win.waitForTimeout(500);
  }
  await win.frameLocator('iframe[title="notes preview"]').getByText("walk the dog").waitFor({ timeout: 20_000 }).catch(() => {});
  check(await win.frameLocator('iframe[title="notes preview"]').getByText("walk the dog").isVisible().catch(() => false), "after Run the preview shows the app again (data kept in SQLite)");
  check(!!url2 && (await answers(url2)), `Run from the Preview tab restarts it (${url2})`);

  // Without Muse: palette → New full-stack app → Run (installs on first run) → Preview.
  await win.keyboard.press("Control+k");
  await win.keyboard.type("New full-stack app");
  await win.keyboard.press("Enter");
  await win.locator("#app-name").fill("todo-board");
  await win.getByRole("button", { name: "Create app" }).click();
  await win.getByRole("tab", { name: /todo-board · Preview/ }).waitFor({ timeout: 10_000 });
  check(existsSync(path.join(project, "apps", "todo-board", "server", "api.ts")), "New full-stack app wrote apps/todo-board");
  check(await win.getByRole("tab", { name: /App\.tsx/ }).isVisible().catch(() => false), "its App.tsx opened in the editor");
  await win.getByLabel("todo-board preview").getByRole("button", { name: "Run", exact: true }).first().click();
  const hand = win.frameLocator('iframe[title="todo-board preview"]');
  await hand.getByText("Nothing here yet.").waitFor({ timeout: 180_000 }).catch(() => {});
  check(await hand.getByText("Nothing here yet.").isVisible().catch(() => false), "first Run installed packages and the starter page renders");
  await shot("04-hand-made");

  await win.evaluate(() => window.polymuse.project.close());
  await win.waitForTimeout(2500);
  check(!(await answers(url2)), "closing the project stops the app");
  check(!(await win.evaluate(() => window.polymuse.apps.list())).length, "no app servers left running");
} catch (e) {
  failed = true;
  console.log("FAIL  exception:", e);
  await shot("99-error").catch(() => {});
} finally {
  await app.close().catch(() => {});
  server.close();
}
console.log(failed ? "\nFULLSTACK SMOKE FAILED" : "\nFULLSTACK SMOKE OK");
process.exit(failed ? 1 : 0);
