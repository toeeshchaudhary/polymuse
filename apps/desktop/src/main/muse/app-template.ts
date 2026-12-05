/**
 * The full-stack starter Muse (and the "New app" command) writes to apps/<name>/.
 * One process, one port: Express serves /api and, in development, Vite's middleware serves
 * the React front end with hot reload. Data lives in SQLite (node:sqlite, built into Node 22+).
 */
export function appTemplate(name: string, title: string): Record<string, string> {
  return {
    "package.json":
      JSON.stringify(
        {
          name,
          private: true,
          type: "module",
          scripts: {
            dev: "tsx watch --clear-screen=false --ignore ./src --ignore ./data server/index.ts",
            build: "vite build",
            start: "tsx server/index.ts --prod",
            typecheck: "tsc --noEmit"
          },
          dependencies: { express: "^5.1.0", react: "^19.1.0", "react-dom": "^19.1.0" },
          devDependencies: {
            "@types/express": "^5.0.3",
            "@types/node": "^22.15.0",
            "@types/react": "^19.1.0",
            "@types/react-dom": "^19.1.0",
            "@vitejs/plugin-react": "^5.0.0",
            tsx: "^4.20.0",
            typescript: "^5.8.0",
            vite: "^7.0.0"
          }
        },
        null,
        2
      ) + "\n",
    ".gitignore": "node_modules/\ndist/\ndata/\n",
    "README.md": `# ${title}

A full-stack app built in Polymuse. Its logic lives in the project's workflows (open them on the canvas in Polymuse); this folder is the shell around them: pages, routes and the database.

- \`server/\`: the back end (Express). \`server/api.ts\` holds the API routes under \`/api\`; \`server/db.ts\` opens the SQLite database in \`data/\`.
- \`src/\`: the front end (React + TypeScript). \`src/App.tsx\` is the page; \`src/api.ts\` calls the back end.
- \`server/workflows.ts\`: runs the project's Polymuse workflows as the back end (\`runWorkflow("name", inputs)\`). The routes \`GET /api/workflows\` and \`POST /api/workflows/<name>\` expose them to the page. They work while Polymuse runs the app (it sets \`POLYMUSE_API\` and \`POLYMUSE_TOKEN\`).
- \`npm run dev\` starts both on one port with hot reload (Polymuse sets \`PORT\`). \`npm run build\` then \`npm start\` runs the production build.
`,
    "tsconfig.json":
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "Bundler",
            jsx: "react-jsx",
            strict: true,
            skipLibCheck: true,
            esModuleInterop: true,
            lib: ["ES2022", "DOM", "DOM.Iterable"],
            types: ["node"],
            noEmit: true
          },
          include: ["src", "server", "vite.config.ts"]
        },
        null,
        2
      ) + "\n",
    "vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({ plugins: [react()] });
`,
    "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title.replace(/</g, "&lt;")}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    "server/index.ts": `import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { api } from "./api.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const prod = process.argv.includes("--prod");
const port = Number(process.env.PORT) || 5173;

const app = express();
const server = http.createServer(app);
app.use(express.json());
app.use("/api", api);

if (prod) {
  app.use(express.static(path.join(root, "dist")));
  app.use((_req, res) => res.sendFile(path.join(root, "dist", "index.html")));
} else {
  // Development: Vite serves the React app with hot reload on the same port.
  const { createServer } = await import("vite");
  const vite = await createServer({ root, server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
  app.use(vite.middlewares);
}

// API errors come back as JSON with a message, not an HTML stack trace.
app.use((err: Error & { status?: number; details?: object }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err.message);
  res.status(err.status ?? 500).json({ error: err.message, ...err.details });
});

server.listen(port, () => console.log(\`App running at http://localhost:\${port}/\`));
`,
    "server/db.ts": `import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

// DATA_DIR lets a deploy keep the database outside the release folder.
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, "app.db"));
db.exec(\`
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
\`);
`,
    "server/workflows.ts": `/**
 * The project's Polymuse workflows as this app's back end. Each saved workflow runs with the
 * inputs you pass (keyed by input block id) and returns its outputs (keyed by output block id).
 * Polymuse sets POLYMUSE_API and POLYMUSE_TOKEN when it runs this app.
 */
export interface WorkflowResult<T = Record<string, unknown>> {
  ok: boolean;
  status: string;
  durationMs: number;
  outputs: T;
  errors: { node: string; message: string }[];
}

export class WorkflowError extends Error {
  constructor(
    message: string,
    public status: number,
    public details: object = {}
  ) {
    super(message);
  }
}

async function call(method: string, path: string, body?: unknown) {
  const base = process.env.POLYMUSE_API;
  if (!base) throw new WorkflowError("Workflows run inside Polymuse. Start this app from Polymuse (Run app) to use them.", 503);
  const res = await fetch(base + path, {
    method,
    headers: { authorization: \`Bearer \${process.env.POLYMUSE_TOKEN ?? ""}\`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  }).catch(() => {
    throw new WorkflowError("Polymuse isn't reachable. Is it still open?", 503);
  });
  const data = await res.json();
  if (!res.ok) throw new WorkflowError(data.error ?? (data.errors?.[0]?.message as string) ?? \`Workflow call failed (\${res.status})\`, res.status, data);
  return data;
}

/** Run a workflow, e.g. runWorkflow("payment-risk", { amounts: [120, 80, 9000] }). */
export function runWorkflow<T = Record<string, unknown>>(name: string, inputs: Record<string, unknown> = {}): Promise<WorkflowResult<T>> {
  return call("POST", \`/workflows/\${encodeURIComponent(name)}/run\`, { inputs });
}

/** Every workflow in the project with its inputs and outputs. */
export function listWorkflows() {
  return call("GET", "/workflows");
}
`,
    "server/api.ts": `import { Router } from "express";
import { db } from "./db.js";
import { listWorkflows, runWorkflow } from "./workflows.js";

export const api = Router();

// The app's logic lives in the project's Polymuse workflows, not in these handlers. A route
// loads what it needs, runs a workflow on it, then stores or returns the result, e.g.:
//
//   api.get("/summary", async (_req, res) => {
//     const items = db.prepare("SELECT text, done FROM items").all();
//     const run = await runWorkflow("items-summary", { items: JSON.stringify(items) });
//     res.json(run.outputs);
//   });
//
// Plain storing and fetching of rows (below) can stay here.

// The project's workflows, callable from the page: POST /api/workflows/<name> { inputs }.
api.get("/workflows", async (_req, res) => {
  res.json(await listWorkflows());
});

api.post("/workflows/:name", async (req, res) => {
  res.json(await runWorkflow(req.params.name, req.body?.inputs ?? {}));
});

api.get("/health", (_req, res) => {
  res.json({ ok: true });
});

api.get("/items", (_req, res) => {
  res.json(db.prepare("SELECT id, text, done, created_at FROM items ORDER BY id DESC").all());
});

api.post("/items", (req, res) => {
  const text = String(req.body?.text ?? "").trim();
  if (!text) return void res.status(400).json({ error: "text is required" });
  const r = db.prepare("INSERT INTO items (text) VALUES (?)").run(text);
  res.status(201).json(db.prepare("SELECT id, text, done, created_at FROM items WHERE id = ?").get(r.lastInsertRowid));
});

api.patch("/items/:id", (req, res) => {
  db.prepare("UPDATE items SET done = ? WHERE id = ?").run(req.body?.done ? 1 : 0, Number(req.params.id));
  res.json(db.prepare("SELECT id, text, done, created_at FROM items WHERE id = ?").get(Number(req.params.id)) ?? null);
});

api.delete("/items/:id", (req, res) => {
  db.prepare("DELETE FROM items WHERE id = ?").run(Number(req.params.id));
  res.status(204).end();
});
`,
    "src/main.tsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
    "src/api.ts": `/** Small typed helpers for the back end's /api routes. */
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? \`\${method} \${url} failed (\${res.status})\`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export interface Item {
  id: number;
  text: string;
  done: number;
  created_at: string;
}

export const listItems = () => call<Item[]>("GET", "/api/items");

/** Run one of the project's Polymuse workflows; outputs are keyed by output block id. */
export const runWorkflow = <T = Record<string, unknown>>(name: string, inputs: Record<string, unknown> = {}) =>
  call<{ ok: boolean; outputs: T; durationMs: number }>("POST", \`/api/workflows/\${encodeURIComponent(name)}\`, { inputs });
export const addItem = (text: string) => call<Item>("POST", "/api/items", { text });
export const setDone = (id: number, done: boolean) => call<Item>("PATCH", \`/api/items/\${id}\`, { done });
export const removeItem = (id: number) => call<void>("DELETE", \`/api/items/\${id}\`);
`,
    "src/App.tsx": `import { useEffect, useState } from "react";
import { addItem, listItems, removeItem, setDone, type Item } from "./api";

export function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const refresh = () => listItems().then(setItems).catch((e) => setError(String(e.message ?? e)));
  useEffect(() => void refresh(), []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      await addItem(text);
      setText("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <main>
      <h1>${title.replace(/[`$\\{}]/g, "")}</h1>
      <form onSubmit={add}>
        <input aria-label="New item" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an item" />
        <button type="submit">Add</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <ul>
        {items.map((it) => (
          <li key={it.id}>
            <label>
              <input type="checkbox" checked={!!it.done} onChange={(e) => setDone(it.id, e.target.checked).then(refresh)} />
              {it.text}
            </label>
            <button aria-label={\`Delete \${it.text}\`} onClick={() => removeItem(it.id).then(refresh)}>
              ×
            </button>
          </li>
        ))}
      </ul>
      {!items.length && <p className="empty">Nothing here yet.</p>}
    </main>
  );
}
`,
    "src/styles.css": `:root {
  color-scheme: light dark;
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
}
body {
  margin: 0;
}
main {
  max-width: 640px;
  margin: 0 auto;
  padding: 48px 20px;
}
h1 {
  font-size: 28px;
  margin: 0 0 24px;
}
form {
  display: flex;
  gap: 8px;
}
input:not([type="checkbox"]) {
  flex: 1;
  padding: 8px 10px;
  font: inherit;
}
button {
  font: inherit;
  padding: 8px 14px;
  cursor: pointer;
}
ul {
  list-style: none;
  padding: 0;
  margin: 24px 0 0;
}
li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent);
}
li button {
  padding: 2px 10px;
}
.empty {
  opacity: 0.6;
}
`
  };
}
