/**
 * What an app's code asks of the project's workflows: which workflows it runs by name and
 * which /api routes it fetches (routes that HTTP-route blocks on the canvas serve).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
/** runWorkflow("name", …), workflows.call("name") on the server or page, or a direct /api/workflows/<name> call. */
const WORKFLOW_CALL = [/\brunWorkflow\s*(?:<[^>()]*>)?\(\s*["'`]([\w.-]+)["'`]/g, /\/api\/workflows\/([\w.-]+)/g];
/** "/api/…" string literals (fetch targets). Template literals keep their static prefix. */
const ROUTE_LITERAL = /["'`](\/api\/[^"'`\s?#]*)/g;
/** Files Polymuse writes into apps; their contents are not the app's own calls. */
const GENERATED = new Set(["server/workflows.ts", "server/polymuse.gen.ts", "src/polymuse.gen.ts"]);

function eachSource(appDir: string, visit: (text: string) => void) {
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const abs = path.join(dir, entry);
      if (statSync(abs).isDirectory()) walk(abs);
      else if (CODE_FILE.test(entry) && !GENERATED.has(path.relative(appDir, abs).split(path.sep).join("/"))) {
        // Commented-out calls don't count. Only whole-line // comments are cut, so URLs stay intact.
        visit(
          readFileSync(abs, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/^\s*\/\/.*$/gm, "")
        );
      }
    }
  };
  walk(path.join(appDir, "server"));
  walk(path.join(appDir, "src"));
}

/**
 * The workflow names an app's code calls. Calls through the generated client
 * (workflows.priceQuote(…)) count when they match one of `known`.
 */
export function workflowsUsedBy(appDir: string, known: string[] = []): Set<string> {
  const used = new Set<string>();
  const byCamel = new Map(known.map((n) => [camelName(n), n]));
  eachSource(appDir, (text) => {
    for (const re of WORKFLOW_CALL) for (const m of text.matchAll(re)) used.add(m[1]);
    for (const m of text.matchAll(/\bworkflows\.([A-Za-z_$][\w$]*)\s*\(/g)) {
      const name = byCamel.get(m[1]);
      if (name) used.add(name);
    }
  });
  return used;
}

/** The /api paths an app's code fetches, e.g. "/api/orders", "/api/orders/" (from `/api/orders/${id}`). */
export function routesUsedBy(appDir: string): Set<string> {
  const used = new Set<string>();
  eachSource(appDir, (text) => {
    for (const m of text.matchAll(ROUTE_LITERAL)) if (!m[1].startsWith("/api/workflows")) used.add(m[1]);
  });
  return used;
}

/** "price-quote" → "priceQuote": the generated client's method name for a workflow. */
export const camelName = (name: string) => name.replace(/[-_.]+([a-z0-9])/gi, (_m, c: string) => c.toUpperCase()).replace(/^[^A-Za-z_$]+/, "_");

/** Folders under apps/ that hold an app (a package.json). */
export function appDirs(root: string): string[] {
  const dir = path.join(root, "apps");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => existsSync(path.join(dir, n, "package.json")))
    .map((n) => path.join(dir, n));
}
