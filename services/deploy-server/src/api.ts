/** The HTTP API: auth, multipart upload, deployment lifecycle, SSE progress and logs. */
import { timingSafeEqual } from "node:crypto";
import { rmSync } from "node:fs";
import http from "node:http";
import type { BundleManifest } from "@polymuse/deploy-client";
import Busboy from "busboy";
import { config, publicUrl, VERSION } from "./config";
import { BuildError } from "./errors";
import { buildRelease, saveUpload } from "./build";
import { slugify, type AppRecord, type Store } from "./state";
import type { Runner } from "./runner";

export class Api {
  private busy = new Set<string>();

  constructor(
    private store: Store,
    private runner: Runner,
    private token: string
  ) {}

  /** Handles /v1/*; returns false for everything else. */
  async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? "/", "http://x");
    if (!url.pathname.startsWith("/v1/")) return false;
    const parts = url.pathname.slice(3).split("/").filter(Boolean);
    const method = req.method ?? "GET";

    try {
      if (parts[0] === "health" && method === "GET") return this.health(res);
      if (!this.authorized(req)) {
        return reply(res, 401, { error: "Missing or wrong token.", code: "unauthorized" });
      }
      if (parts[0] === "apps" && parts.length === 1 && method === "GET") {
        return reply(res, 200, { apps: this.store.list().map((a) => this.store.toDeployment(a)) });
      }
      if (parts[0] === "deploy" && parts.length === 1 && method === "POST") {
        await this.deploy(req, res);
        return true;
      }
      if (parts[0] === "apps" && parts.length >= 2) {
        const slug = decodeURIComponent(parts[1]);
        const record = this.store.get(slug);
        if (!record) return reply(res, 404, { error: `No app called ${slug}.`, code: "not_found" });
        if (parts.length === 2 && method === "GET") return reply(res, 200, { app: this.store.toDeployment(record) });
        if (parts.length === 2 && method === "DELETE") {
          await this.runner.stop(slug);
          this.store.delete(slug);
          rmSync(`${config.dataDir}/apps/${slug}`, { recursive: true, force: true });
          return reply(res, 200, { ok: true });
        }
        if (parts.length === 3) {
          if (parts[2] === "events" && method === "GET") return this.events(req, res, record);
          if (parts[2] === "logs" && method === "GET") return this.logs(req, res, record, url);
          if (method === "POST" && (parts[2] === "start" || parts[2] === "stop" || parts[2] === "restart" || parts[2] === "rollback")) {
            await this.action(parts[2], record, res);
            return true;
          }
        }
      }
      return reply(res, 404, { error: `No route for ${method} ${url.pathname}.`, code: "not_found" });
    } catch (e) {
      const err = e instanceof BuildError ? e : null;
      return reply(res, err ? 422 : 500, {
        error: e instanceof Error ? e.message : String(e),
        code: err?.code ?? "internal"
      });
    }
  }

  private health(res: http.ServerResponse) {
    return reply(res, 200, {
      ok: true,
      version: VERSION,
      domain: config.domain,
      scheme: config.scheme,
      apps: this.store.list().length,
      runtimes: ["nodejs", "python"]
    });
  }

  private authorized(req: http.IncomingMessage) {
    const got = Buffer.from(String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
    const want = Buffer.from(this.token);
    return got.length === want.length && timingSafeEqual(got, want);
  }

  private async deploy(req: http.IncomingMessage, res: http.ServerResponse) {
    const form = await readForm(req);
    if (!form.manifest) throw new BuildError("bundle_invalid", "The manifest is missing.");
    if (!form.file) throw new BuildError("bundle_invalid", "The bundle is missing.");
    let manifest: BundleManifest;
    try {
      manifest = JSON.parse(form.manifest) as BundleManifest;
    } catch {
      throw new BuildError("bundle_invalid", "The manifest isn't JSON.");
    }
    if (!manifest.target || (manifest.target.kind !== "app" && manifest.target.kind !== "workflow")) {
      throw new BuildError("bundle_invalid", "The manifest has no target.");
    }
    if (form.tooLarge) throw new BuildError("bundle_too_large", `The bundle is larger than ${config.maxBytes / 1024 / 1024} MB.`);

    const existing = this.store
      .list()
      .find((a) => a.target.kind === manifest.target.kind && a.target.name === manifest.target.name);
    const wanted = form.name ? slugify(form.name) : existing?.slug ?? this.store.allocateSlug(manifest.target.name);

    // Same bytes, already built and live: nothing to do.
    if (existing && !form.force && existing.hash && existing.status === "live" && existing.hash === manifest.hash) {
      rmSync(form.path, { force: true });
      return reply(res, 200, { deployment: this.store.toDeployment(existing), reused: true });
    }

    if (this.busy.has(wanted)) {
      rmSync(form.path, { force: true });
      return reply(res, 409, { error: "A deploy of this app is already running.", code: "internal" });
    }
    this.busy.add(wanted);

    const record: AppRecord = existing ?? {
      slug: wanted,
      target: manifest.target,
      status: "queued",
      phase: "queued",
      hash: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      releases: [],
      env: {}
    };
    record.target = manifest.target;
    record.env = { ...(existing?.env ?? {}), ...(manifest.env ?? {}) };
    record.status = "queued";
    record.phase = "queued";
    record.error = undefined;
    this.store.upsert(record);
    this.store.clearLogs(record.slug);
    void this.build(record, manifest, form.path, form.force);

    return reply(res, 202, { deployment: this.store.toDeployment(record), reused: false });
  }

  private async build(record: AppRecord, manifest: BundleManifest, bundlePath: string, force: boolean) {
    const slug = record.slug;
    try {
      this.store.setPhase(record, "building", "Building", { progress: 0 });
      const built = await buildRelease(slug, manifest, bundlePath, {
        progress: (message, percent) => this.store.setPhase(record, "building", message, { progress: percent }),
        log: (line) => this.store.log(slug, line)
      });
      record.hash = built.hash;
      const dropped = this.store.addRelease(record, { hash: built.hash, dir: built.dir, createdAt: new Date().toISOString(), bytes: built.bytes });
      for (const d of dropped) if (d.hash !== record.hash) rmSync(d.dir, { recursive: true, force: true });
      this.store.upsert(record);

      this.store.setPhase(record, "starting", "Starting", { progress: 90 });
      await this.runner.start(record, built.dir);
      record.status = "live";
      record.phase = "live";
      record.updatedAt = new Date().toISOString();
      this.store.upsert(record);
      this.store.event(slug, "live", "Live");
      this.store.log(slug, `live at ${publicUrl(slug)}`);
      if (built.cached && force) this.store.log(slug, "rebuilt the cached release");
    } catch (e) {
      const err = e instanceof BuildError ? e.toJSON() : { code: "internal" as const, message: e instanceof Error ? e.message : String(e) };
      this.store.log(slug, `failed: ${err.message}`);
      record.status = "failed";
      record.error = err;
      this.store.setPhase(record, "failed", err.message, { error: err });
      await this.runner.stop(slug, { keepStatus: true }).catch(() => {});
    } finally {
      rmSync(bundlePath, { force: true });
      this.busy.delete(slug);
    }
  }

  private events(req: http.IncomingMessage, res: http.ServerResponse, record: AppRecord) {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    });
    const send = (e: unknown) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    send({ slug: record.slug, phase: record.phase, message: record.phase, error: record.error });
    if (record.status === "live") send({ slug: record.slug, phase: "live", message: "Live" });
    if (record.status === "failed" && record.error) send({ slug: record.slug, phase: "failed", message: record.error.message, error: record.error });
    const onEvent = (e: { slug: string }) => {
      if (e.slug === record.slug) send(e);
    };
    this.store.on("event", onEvent);
    const beat = setInterval(() => res.write(": ping\n\n"), 15_000);
    req.on("close", () => {
      clearInterval(beat);
      this.store.off("event", onEvent);
    });
    return true;
  }

  private logs(req: http.IncomingMessage, res: http.ServerResponse, record: AppRecord, url: URL) {
    const n = Math.min(Number(url.searchParams.get("n")) || 500, 2000);
    if (url.searchParams.get("follow") !== "1") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end(this.store.tail(record.slug, n) + "\n");
      return true;
    }
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    });
    for (const line of this.store.tail(record.slug, n).split("\n")) if (line) res.write(`data: ${line}\n\n`);
    const onLog = (slug: string, line: string) => {
      if (slug === record.slug) res.write(`data: ${line.replace(/\n/g, " ")}\n\n`);
    };
    this.store.on("log", onLog);
    const beat = setInterval(() => res.write(": ping\n\n"), 15_000);
    req.on("close", () => {
      clearInterval(beat);
      this.store.off("log", onLog);
    });
    return true;
  }

  private async action(action: string, record: AppRecord, res: http.ServerResponse) {
    const slug = record.slug;
    if (action === "stop") {
      await this.runner.stop(slug);
      return reply(res, 200, { app: this.store.toDeployment(record) });
    }
    if (action === "start" || action === "restart") {
      const dir = this.runner.latestDir(record);
      if (!dir) return reply(res, 409, { error: "No release to start.", code: "internal" });
      this.store.setPhase(record, "starting", "Starting");
      await this.runner.start(record, dir);
      record.status = "live";
      this.store.setPhase(record, "live", "Live");
      return reply(res, 200, { app: this.store.toDeployment(record) });
    }
    // rollback: move to the previous release
    const next = record.releases.find((r) => r.hash !== record.hash);
    if (!next) return reply(res, 409, { error: "There is no older release to roll back to.", code: "internal" });
    this.store.setPhase(record, "starting", `Rolling back to ${next.hash.slice(0, 8)}`);
    await this.runner.start(record, next.dir);
    record.hash = next.hash;
    record.status = "live";
    this.store.setPhase(record, "live", "Live");
    return reply(res, 200, { app: this.store.toDeployment(record) });
  }
}

interface Form {
  manifest?: string;
  path: string;
  name?: string;
  force: boolean;
  tooLarge: boolean;
  file: boolean;
}

function readForm(req: http.IncomingMessage): Promise<Form> {
  return new Promise((resolve, reject) => {
    const out: Form = { path: "", force: false, tooLarge: false, file: false };
    let pending: Promise<unknown> | null = null;
    const bb = Busboy({ headers: req.headers, limits: { fileSize: config.maxBytes, files: 1, fields: 10 } });
    bb.on("field", (name, value) => {
      if (name === "manifest") out.manifest = value;
      if (name === "name") out.name = value;
      if (name === "force") out.force = value === "1";
    });
    bb.on("file", (name, stream, info) => {
      if (name !== "bundle") {
        stream.resume();
        return;
      }
      out.file = true;
      stream.on("limit", () => {
        out.tooLarge = true;
      });
      pending = saveUpload(stream, info.filename || "bundle.tar.gz")
        .then((p) => {
          out.path = p;
        })
        .catch(reject);
    });
    bb.on("error", reject);
    bb.on("finish", () => {
      void Promise.resolve(pending)
        .then(() => {
          if (!out.path) reject(new BuildError("bundle_invalid", "No bundle arrived."));
          else resolve(out);
        })
        .catch(reject);
    });
    req.pipe(bb);
  });
}

function reply(res: http.ServerResponse, status: number, body: unknown) {
  if (res.writableEnded) return true;
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
  return true;
}
