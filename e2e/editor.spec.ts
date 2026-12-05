import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const node = (page: Page, text: string) => page.locator(".react-flow__node").filter({ hasText: text }).first();

async function ready(page: Page) {
  await page.goto("/");
  // three services discovered: Python (8), TypeScript (7), Graft (3)
  await expect(page.getByText("localhost:8101/mcp · 8 fn")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("localhost:8102/mcp · 7 fn")).toBeVisible();
  await expect(page.getByText("graft · 3 fn")).toBeVisible();
}

test("discovers services and executes the cross-language demo workflow", async ({ page }) => {
  await ready(page);
  await expect(page.locator(".react-flow__node")).toHaveCount(13);
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText(/Run succeeded/)).toBeVisible({ timeout: 20_000 });
  await expect(node(page, "Risk Output")).toContainText("Risk level: LOW (8.3 / 100)");
  await expect(node(page, "Report Output")).toContainText("Unusual transactions: 1");
  await expect(node(page, "Anomaly Chart")).toContainText("1 unusual value");
  // trace shows each runtime
  const trace = (re: RegExp) => page.locator("div.whitespace-pre-wrap").filter({ hasText: re }).first();
  await expect(trace(/PYTHON\s*SUCCESS\s+calculate_average/)).toBeVisible();
  await expect(trace(/NODEJS\s*SUCCESS\s+calculateRiskScore/)).toBeVisible();
});

test("inspector shows inputs/outputs and can run a single node", async ({ page }) => {
  await ready(page);
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText(/Run succeeded/)).toBeVisible({ timeout: 20_000 });
  await node(page, "Detect Outliers").click();
  const inspector = page.locator('aside[aria-label="Inspector"]');
  await expect(inspector).toContainText("Graftcode MCP · tools/call");
  await expect(inspector).toContainText("Resolved inputs");
  await expect(inspector).toContainText("15,000");
  await inspector.getByRole("button", { name: "Run this node" }).click();
  await expect(page.getByText(/Executing 1 node/).first()).toBeVisible();
});

test("library drag-and-drop adds a node and connections are validated", async ({ page }) => {
  await ready(page);
  const canvas = page.locator(".react-flow__pane");
  await page.keyboard.press("Control+Shift+F"); // Functions view
  await page.getByText("Calculate Stddev", { exact: true }).dragTo(canvas, { targetPosition: { x: 300, y: 600 } });
  await expect(page.locator(".react-flow__node")).toHaveCount(14);
  const stddev = node(page, "Calculate Stddev");
  // Connect Transaction Values.result → stddev.numbers by dragging handles
  const src = node(page, "Transaction Values").locator('.react-flow__handle[data-handleid="result"]');
  const dst = stddev.locator('.react-flow__handle[data-handleid="numbers"]');
  await src.dragTo(dst);
  await expect(page.locator(".react-flow__edge")).toHaveCount(18);
  // Same input twice is rejected (multiple conflicting inputs)
  await node(page, "Calculate Sum").locator('.react-flow__handle[data-handleid="result"]').dragTo(dst);
  await expect(page.locator(".react-flow__edge")).toHaveCount(18);
  // Undo removes the edge, redo restores it
  await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+z");
  await expect(page.locator(".react-flow__edge")).toHaveCount(17);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator(".react-flow__edge")).toHaveCount(18);
});

test("a disconnected service fails gracefully and blocks dependents", async ({ page }) => {
  await ready(page);
  const py = page.locator("li").filter({ hasText: "Python Analytics" });
  await py.hover();
  await py.getByRole("button", { name: "Disconnect" }).click();
  await expect(node(page, "calculate_average").or(node(page, "Unresolved")).first()).toContainText("Unresolved");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText(/Partial run/)).toBeVisible({ timeout: 20_000 });
  await expect(node(page, "Risk Output")).toContainText(/Blocked/);
  // independent native branch still succeeded
  await expect(node(page, "Transaction Count")).toContainText("12");
  // reconnect re-binds the nodes
  await py.hover();
  await py.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("localhost:8101/mcp · 8 fn")).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText(/Run succeeded/)).toBeVisible({ timeout: 20_000 });
});

test("export excludes credentials and re-imports", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Workflow menu" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: /Export JSON/ }).click()]);
  const json = readFileSync((await download.path())!, "utf8");
  const doc = JSON.parse(json);
  expect(doc.schemaVersion).toBe(1);
  expect(doc.nodes).toHaveLength(13);
  expect(json).not.toMatch(/credentialReference|projectKey|Authorization/i);

  await page.getByRole("button", { name: "Workflow menu" }).click();
  await page.getByRole("menuitem", { name: /New workflow/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await page.locator('input[type="file"]').setInputFiles({ name: "wf.json", mimeType: "application/json", buffer: Buffer.from(json) });
  await expect(page.locator(".react-flow__node")).toHaveCount(13);
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText(/Run succeeded/)).toBeVisible({ timeout: 20_000 });
});

test("workspace survives a reload and the palette adds nodes", async ({ page }) => {
  await ready(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("add moving average");
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(14);
  await page.keyboard.press("Control+s");
  await expect(page.getByLabel("Status bar").getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(14, { timeout: 15_000 });
  await expect(node(page, "Moving Average")).toBeVisible();
});
