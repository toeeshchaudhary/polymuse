// Live-model smoke: the real Muse agent against a real OpenAI-compatible provider (no mock).
//   MUSE_LIVE_KEY=... [MUSE_LIVE_BASE=https://api.deepseek.com/v1] [MUSE_LIVE_MODEL=deepseek-chat] node scripts/live-muse-smoke.mjs
// Asks for a payment-scoring app on the sample's transaction-analysis workflow, then checks what Muse built.
// The key is passed to the app only through settings; it is never printed. Screenshots: .gg-run/live-muse-smoke/.
import { _electron as electron } from "@playwright/test";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const key = process.env.MUSE_LIVE_KEY;
if (!key) throw new Error("Set MUSE_LIVE_KEY (and optionally MUSE_LIVE_BASE, MUSE_LIVE_MODEL).");
const baseUrl = process.env.MUSE_LIVE_BASE ?? "https://api.deepseek.com/v1";
const model = process.env.MUSE_LIVE_MODEL ?? "deepseek-chat";
const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const out = path.resolve(appDir, "..", "..", ".gg-run", "live-muse-smoke");
const project = path.join(out, "Sample");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(appDir, "resources", "sample"), project, { recursive: true });

let failed = false;
const check = (ok, m) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${m}`);
  if (!ok) failed = true;
};
const app = await electron.launch({ args: [appDir, `--user-data-dir=${path.join(out, "user-data")}`], cwd: appDir, timeout: 60_000 });
const win = await app.firstWindow();
try {
  await win.getByRole("heading", { name: "Polymuse" }).waitFor({ timeout: 30_000 });
  await win.evaluate((s) => window.polymuse.muse.saveSettings(s), { preset: "custom", baseUrl, model, apiKey: key, autonomy: "auto" });
  await win.evaluate((p) => window.polymuse.project.open(p), project);
  await win.getByRole("navigation", { name: "Views" }).waitFor({ timeout: 30_000 });
  await win.keyboard.press("Control+Shift+A");
  await win.getByRole("textbox", { name: "Message Muse" }).fill("Make a web app that scores a batch of payments with my transaction-analysis workflow. Test it before you finish.");
  await win.keyboard.press("Enter");
  const t0 = Date.now();
  await win.waitForTimeout(1500);
  const approved = new Set();
  while (Date.now() - t0 < 600_000) {
    const cur = await win.evaluate(() => window.polymuse.muse.history());
    if (!cur.busy) break;
    // Commands need approval by design: approve them here and log what was approved.
    for (const i of cur.items.filter((x) => x.kind === "approval" && x.status === "pending" && !approved.has(x.id))) {
      approved.add(i.id);
      console.log(`  approving: ${String(i.message).replace(/\s+/g, " ").slice(0, 160)}`);
      await win.evaluate((id) => window.polymuse.muse.approve(id, true), i.id);
    }
    await win.waitForTimeout(1000);
  }
  const h = await win.evaluate(() => window.polymuse.muse.history());
  console.log(`turn finished in ${((Date.now() - t0) / 1000).toFixed(1)}s, busy=${h.busy}`);
  const tools = h.items.filter((i) => i.kind === "tool");
  for (const t of tools) console.log(`  ${t.status}  ${String(t.title).slice(0, 120)}`);
  const final = h.items.filter((i) => i.kind === "assistant" || i.kind === "text").at(-1);
  console.log("final:", JSON.stringify(final ?? h.items.at(-1)).slice(0, 500));
  check(!h.busy, "the turn finished within 10 minutes");
  check(tools.length > 0, `Muse used tools (${tools.length} calls)`);
  check(tools.some((t) => /workflows?\//.test(String(t.title))), "Muse called the workflow through the app's API");
  check(tools.filter((t) => t.status !== "ok").length <= 2, `at most 2 failed tool calls (${tools.filter((t) => t.status !== "ok").length})`);
  await win.screenshot({ path: path.join(out, "final.png") });
} catch (e) {
  check(false, `exception: ${e instanceof Error ? e.message : e}`);
}
await app.close().catch(() => {});
console.log(failed ? "LIVE SMOKE FAILED" : "LIVE SMOKE PASSED");
process.exit(failed ? 1 : 0);
