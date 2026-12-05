import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { workflowsUsedBy } from "../src/main/muse/app-tools";
import { appTemplate } from "../src/main/muse/app-template";

const roots: string[] = [];
function app(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pm-app-"));
  roots.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}
afterEach(() => roots.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("workflowsUsedBy", () => {
  it("finds no workflows in the untouched starter app", () => {
    expect([...workflowsUsedBy(app(appTemplate("demo", "Demo")))]).toEqual([]);
  });

  it("finds server and page calls, typed or not", () => {
    const dir = app({
      "server/api.ts": `const a = await runWorkflow("price-quote", { x: 1 });\nconst b = await runWorkflow<{ total: number }>('budget.summary', {});`,
      "src/pages/Stats.tsx": "fetch(`/api/workflows/habit-streaks`, { method: 'POST' })",
      "src/api.ts": "export const run = (name: string) => call(\"POST\", `/api/workflows/${encodeURIComponent(name)}`);"
    });
    expect([...workflowsUsedBy(dir)].sort()).toEqual(["budget.summary", "habit-streaks", "price-quote"]);
  });

  it("ignores whole-line and block comments, keeping URLs intact", () => {
    const dir = app({
      "server/api.ts": `// runWorkflow("old")\n  /* runWorkflow("older") */\nconst r = await runWorkflow("live", {});\nfetch("http://localhost/api/workflows/remote")`
    });
    expect([...workflowsUsedBy(dir)].sort()).toEqual(["live", "remote"]);
  });

  it("ignores the helper's own examples, node_modules and files outside server/ and src/", () => {
    const dir = app({
      "server/workflows.ts": `/** runWorkflow("payment-risk", { amounts: [1] }) */`,
      "server/node_modules/x/index.js": `runWorkflow("dep")`,
      "README.md": `runWorkflow("docs")`,
      "scripts/seed.ts": `runWorkflow("seed")`
    });
    expect([...workflowsUsedBy(dir)]).toEqual([]);
  });
});
