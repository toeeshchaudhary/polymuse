/**
 * The project's Polymuse workflows as this app's back end.
 *
 * - workflowRoutes: /api requests the app doesn't handle itself go to the workflow whose HTTP
 *   route block matches (POST /api/orders → the workflow with that route).
 * - runWorkflow(name, inputs): run any workflow by name; polymuse.gen.ts has typed versions.
 *
 * Polymuse sets POLYMUSE_API and POLYMUSE_TOKEN when it runs the app. Started some other way,
 * the app reads <project>/.polymuse/serve.json, written by the Polymuse desktop app and by
 * `polymuse serve`.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextFunction, Request, Response } from "express";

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

const serveFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".polymuse", "serve.json");

function connection(): { url: string; token: string } {
  if (process.env.POLYMUSE_API) return { url: process.env.POLYMUSE_API, token: process.env.POLYMUSE_TOKEN ?? "" };
  if (existsSync(serveFile)) {
    try {
      const s = JSON.parse(readFileSync(serveFile, "utf8"));
      if (s.url && s.token) return { url: s.url, token: s.token };
    } catch {
      /* fall through */
    }
  }
  throw new WorkflowError("This app's back end is Polymuse workflows. Start it from Polymuse (Run app), or keep the Polymuse desktop app or `polymuse serve` running for this project.", 503);
}

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const { url, token } = connection();
  return fetch(url + path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...headers },
    body: body === undefined || method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body)
  }).catch(() => {
    throw new WorkflowError("Polymuse isn't reachable. Is it (or polymuse serve) still running?", 503);
  });
}

/** Run a workflow, e.g. runWorkflow("payment-risk", { amounts: [120, 80, 9000] }). Prefer the typed workflows.<name>() from polymuse.gen.ts. */
export async function runWorkflow<T = Record<string, unknown>>(name: string, inputs: Record<string, unknown> = {}): Promise<WorkflowResult<T>> {
  const res = await call("POST", `/workflows/${encodeURIComponent(name)}/run`, { inputs });
  const data = await res.json();
  if (!res.ok) throw new WorkflowError(data.error ?? (data.errors?.[0]?.message as string) ?? `Workflow ${name} failed (${res.status})`, res.status, data);
  return data;
}

/** Every workflow in the project with its inputs, outputs and routes. */
export async function listWorkflows() {
  return (await call("GET", "/workflows")).json();
}

/** Express middleware: serve the request with the workflow whose HTTP route matches it. */
export async function workflowRoutes(req: Request, res: Response, next: NextFunction) {
  try {
    const r = await call(req.method, `/routes${req.originalUrl}`, req.body, { accept: String(req.headers.accept ?? "application/json") });
    res.status(r.status);
    r.headers.forEach((v, k) => {
      if (!["content-length", "transfer-encoding", "connection", "date"].includes(k)) res.setHeader(k, v);
    });
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    next(e);
  }
}
