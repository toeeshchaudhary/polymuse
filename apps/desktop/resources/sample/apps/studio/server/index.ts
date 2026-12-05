import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { api } from "./api.js";
import { workflowRoutes } from "./workflows.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const prod = process.argv.includes("--prod");
const port = Number(process.env.PORT) || 5173;

const app = express();
const server = http.createServer(app);
app.use(express.json());
app.use("/api", api);
// Every other /api request is served by the workflow whose HTTP route block matches it.
app.use("/api", workflowRoutes);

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

server.listen(port, () => console.log(`App running at http://localhost:${port}/`));
