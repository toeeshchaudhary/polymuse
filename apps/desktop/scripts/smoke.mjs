// Desktop smoke test: launches the real Electron app against a fresh copy of the sample
// project, waits for the real Graftcode Gateways, runs the workflow, opens a code tab and
// the terminal. Screenshots land in .gg-run/desktop-smoke/.
// Usage: node scripts/smoke.mjs  (needs gg; editor + desktop built)
//        POLYMUSE_EXE=dist-installer/win-unpacked/Polymuse.exe node scripts/smoke.mjs
import { _electron as electron } from "@playwright/test";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const out = path.resolve(appDir, "..", "..", ".gg-run", "desktop-smoke");
const project = path.join(out, "Sample");
const userData = path.join(out, "user-data");
rmSync(project, { recursive: true, force: true });
rmSync(userData, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(appDir, "resources", "sample"), project, { recursive: true });

const step = (m) => console.log(`\n== ${m}`);
// POLYMUSE_EXE=path/to/Polymuse.exe smoke-tests a packaged build instead of the dev tree.
const exe = process.env.POLYMUSE_EXE;
const app = await electron.launch(
  exe ? { executablePath: exe, args: [`--user-data-dir=${userData}`], timeout: 60_000 } : { args: [appDir, `--user-data-dir=${userData}`], cwd: appDir, timeout: 60_000 }
);
app.process().stdout?.on("data", (d) => process.stdout.write(`[main] ${d}`));
app.process().stderr?.on("data", (d) => process.stdout.write(`[main!] ${d}`));
const win = await app.firstWindow();
win.on("console", (m) => m.type() !== "debug" && console.log(`[renderer:${m.type()}] ${m.text()}`));
win.on("pageerror", (e) => console.log(`[renderer:pageerror] ${e.message}`));
await win.setViewportSize?.({ width: 1440, height: 900 }).catch(() => {});
const shot = (n) => win.screenshot({ path: path.join(out, `${n}.png`) });
let failed = false;
const check = (ok, m) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${m}`);
  if (!ok) failed = true;
};

try {
  step("welcome");
  await win.getByRole("heading", { name: "Polymuse" }).waitFor({ timeout: 30_000 });
  await shot("01-welcome");
  check(true, "welcome screen renders");

  step("open sample project");
  await win.evaluate((p) => window.polymuse.project.open(p), project);
  await win.getByRole("navigation", { name: "Views" }).waitFor({ timeout: 30_000 });

  step("wait for gateways (real gg)");
  const t0 = Date.now();
  let states = [];
  while (Date.now() - t0 < 300_000) {
    states = await win.evaluate(() => window.polymuse.gateways.list());
    if (states.length && states.every((s) => s.status === "running" || s.status === "failed")) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  for (const s of states) check(s.status === "running", `gateway ${s.module} ${s.status} ${s.mcpUrl} ${s.error ?? ""}`);
  console.log(`gateways settled in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  step("functions discovered");
  await win.keyboard.press("Control+Shift+F");
  await win.waitForTimeout(4000);
  const fnCount = await win.locator('aside[aria-label="Side bar"] li button').count();
  check(fnCount >= 10, `function library shows ${fnCount} functions`);
  await shot("02-functions");

  step("open a workflow and run it");
  const wf = await win.evaluate(() => window.polymuse.fs.tree());
  const wfFiles = (wf.find((n) => n.name === "workflows")?.children ?? []).map((n) => n.path);
  console.log("workflows:", wfFiles.join(", "));
  await win.keyboard.press("Control+Shift+W");
  const target = wfFiles.find((f) => /transaction/i.test(f)) ?? wfFiles[0];
  await win.getByRole("button", { name: new RegExp(path.basename(target).replace(/\.polymuse\.json$|\.json$/, ""), "i") }).first().click();
  await win.waitForTimeout(2500);
  await win.locator(".react-flow__pane").click({ position: { x: 20, y: 200 } });
  await win.keyboard.press("Control+Enter");
  const status = win.locator("footer");
  await win.waitForFunction(() => /succeeded|failed|success|error/i.test(document.querySelector("footer")?.textContent ?? ""), null, { timeout: 120_000 }).catch(() => {});
  const footer = (await status.textContent()) ?? "";
  console.log("status bar:", footer);
  check(/succe/i.test(footer), "workflow run succeeded on real gg");
  await shot("03-run");

  step("code tab");
  await win.keyboard.press("Control+Shift+E");
  await win.waitForTimeout(500);
  const pyFile = await win.evaluate(async () => {
    const t = await window.polymuse.fs.tree();
    const walk = (ns) => ns.flatMap((n) => (n.children ? walk(n.children) : [n.path]));
    return walk(t).find((p) => p.endsWith(".py"));
  });
  // Expand folders along the path via the tree UI (rows carry their path as title).
  const segs = pyFile.split("/");
  for (let i = 1; i < segs.length; i++) {
    const row = win.locator(`[role=treeitem][title="${segs.slice(0, i).join("/")}"]`);
    if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
    await win.waitForTimeout(150);
  }
  await win.locator(`[role=treeitem][title="${pyFile}"]`).dblclick();
  await win.locator(".monaco-editor .view-lines").waitFor({ timeout: 30_000 });
  await win.waitForTimeout(800);
  const code = await win.locator(".monaco-editor .view-lines").textContent();
  check(/def\s/.test((code ?? "").replace(/ /g, " ")), `Monaco shows ${pyFile}`);
  await shot("04-code");

  step("terminal");
  await win.keyboard.press("Control+`");
  await win.locator(".xterm").waitFor({ timeout: 20_000 });
  await win.waitForTimeout(2500);
  await win.locator(".xterm").click();
  await win.keyboard.type("echo polymuse-$((6*7))");
  await win.keyboard.press("Enter");
  await win.keyboard.type("Write-Output ('polymuse-' + (6*7))");
  await win.keyboard.press("Enter");
  await win.waitForTimeout(2500);
  const term = await win.locator(".xterm-rows").textContent();
  check(/polymuse-42/.test(term ?? ""), "terminal runs a shell command");
  await shot("05-terminal");

  // Every scaffold has scale(values: JSON text, factor) -> JSON text.
  const mcpCall = async (url, nameRe, args) => {
    const h = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    const post = async (body, sid) => {
      const r = await fetch(url, { method: "POST", headers: { ...h, ...(sid ? { "mcp-session-id": sid } : {}) }, body: JSON.stringify(body) });
      const t = await r.text();
      return { sid: r.headers.get("mcp-session-id"), body: t ? JSON.parse(t.replace(/^data: /m, "")) : null };
    };
    const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } } });
    await post({ jsonrpc: "2.0", method: "notifications/initialized" }, init.sid);
    const tools = (await post({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, init.sid)).body.result.tools;
    const tool = tools.find((t) => nameRe.test(t.name));
    const res = await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: tool.name, arguments: args } }, init.sid);
    return { count: tools.length, value: res.body.result?.structuredContent?.value ?? res.body.result?.content?.[0]?.text };
  };
  for (const language of ["java", "csharp", "php", "ruby"]) {
    step(`new ${language} module`);
    const name = `smoke-${language}`;
    const t1 = Date.now();
    await win.evaluate((req) => window.polymuse.modules.create(req), { name, language });
    let st;
    while (Date.now() - t1 < 300_000) {
      st = (await win.evaluate(() => window.polymuse.gateways.list())).find((s) => s.module === name);
      if (st && (st.status === "running" || st.status === "failed")) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    const secs = ((Date.now() - t1) / 1000).toFixed(1);
    check(st?.status === "running", `${language} gateway ${st?.status} ${st?.error ?? ""} (${secs}s)`);
    if (st?.status !== "running") {
      const logs = await win.evaluate((m) => window.polymuse.gateways.logs(m), name);
      console.log(logs.slice(-12).map((l) => `    ${l.text}`).join("\n"));
      continue;
    }
    const r = await mcpCall(st.mcpUrl, /^scale$/i, { values: "[1,2,3]", factor: 2 });
    let decoded;
    try { decoded = JSON.parse(String(r.value)); } catch { decoded = r.value; }
    check(Array.isArray(decoded) && decoded.join() === "2,4,6", `${language}: ${r.count} tools, scale([1,2,3], 2) = ${r.value}`);
  }
  await win.keyboard.press("Control+Shift+G");
  await win.waitForTimeout(3000);
  await shot("06-services");
} catch (e) {
  failed = true;
  console.log("FAIL  exception:", e);
  await shot("99-error").catch(() => {});
} finally {
  await app.close().catch(() => {});
}
console.log(failed ? "\nSMOKE FAILED" : "\nSMOKE OK");
process.exit(failed ? 1 : 0);
