import { Router } from "express";
import { listWorkflows, runWorkflow } from "./workflows.js";

export const api = Router();

// This app has almost no server code: its back end is the project's workflows.
//   GET/POST /api/notes, DELETE /api/notes/:id   → notes-list, notes-create, notes-delete
//   POST /api/ml/train, GET /api/ml/runs         → ml-train, ml-runs
//   GET /api/weather                             → weather-history
// Requests this router doesn't handle reach those workflows' HTTP route blocks (see
// workflowRoutes in index.ts). Workflows without a route are run by name below.

api.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Any workflow by name, e.g. POST /api/workflows/weather-log { inputs: {} }.
api.get("/workflows", async (_req, res) => {
  res.json(await listWorkflows());
});

api.post("/workflows/:name", async (req, res) => {
  res.json(await runWorkflow(req.params.name, req.body?.inputs ?? {}));
});
