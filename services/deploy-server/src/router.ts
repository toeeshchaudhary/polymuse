/**
 * Host-based routing: `<slug>.localhost:8787` (or `<slug>.<PUBLIC_DOMAIN>`) → the app's
 * loopback port. One port is published, so the container can run any number of apps.
 */
import http from "node:http";
import net from "node:net";
import { config, publicUrl } from "./config";
import type { Runner } from "./runner";
import type { Store } from "./state";
import { dashboardHtml, errorPage, workflowPage } from "./html";
import type { WorkflowApi } from "@polymuse/runtime";

export class Router {
  constructor(
    private store: Store,
    private runner: Runner
  ) {}

  /** The deployment a request is for, from the Host header (or ?app= as a fallback). */
  slugFor(req: http.IncomingMessage): string | null {
    const raw = String(req.headers.host ?? "").toLowerCase();
    const host = raw.replace(/:\d+$/, "");
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.searchParams.get("app")) return url.searchParams.get("app");
    if (config.domain && host.endsWith(`.${config.domain}`)) {
      return host.slice(0, -(config.domain.length + 1)) || null;
    }
    const m = /^([a-z0-9][a-z0-9-]*)\.localhost$/.exec(host);
    if (m) return m[1];
    // LAN access by IP: http://192.168.1.5:8787/?app=invoice
    return null;
  }

  handle = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const slug = this.slugFor(req);
    const url = new URL(req.url ?? "/", "http://localhost");

    if (!slug) {
      if (url.pathname === "/v1/health" || url.pathname.startsWith("/v1/")) {
        // The API handles its own paths; this is only reached for unknown hosts.
        return json(res, 404, { error: "Use the deploy server's API from its configured URL." });
      }
      return html(res, 200, dashboardHtml(this.store));
    }

    const record = this.store.get(slug);
    if (!record) return html(res, 404, errorPage(`No app called ${slug}`, "Check the address, or deploy it from Polymuse."));

    if (url.pathname === "/__pm/health") {
      return json(res, 200, { ok: true, slug, status: record.status, release: record.hash, url: publicUrl(slug) });
    }

    const port = this.runner.port(slug);
    if (port) return proxy(req, res, port, this.clientIp(req));

    const api = this.runner.workflowApi(slug);
    if (api) {
      if (url.pathname === "/" || url.pathname === "/index.html") {
        let page = errorPage("Workflow unavailable", "The workflow API isn't running.");
        try {
          page = workflowPage(slug, api.contracts());
        } catch {
          /* keep the error page */
        }
        return html(res, 200, page);
      }
      if (url.pathname === "/workflows" || url.pathname.startsWith("/workflows/")) {
        return proxyTo(req, res, api.url, { authorization: `Bearer ${api.token}` });
      }
      // A workflow deployment has no app of its own: its HTTP-route blocks are its API.
      // (App deployments forward /api to the workflow API through the app's own server.)
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        const target = new URL(`/routes${url.pathname}${url.search}`, api.url);
        req.url = target.pathname + target.search;
        return proxyTo(req, res, api.url, { authorization: `Bearer ${api.token}`, "x-forwarded-for": this.clientIp(req) });
      }
    }

    return html(res, 503, errorPage(record.status === "building" ? "Building" : "Not running", record.error?.message ?? "This app is starting or stopped."));
  };

  /** WebSocket (and any other Upgrade) passthrough. */
  upgrade = (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    const slug = this.slugFor(req);
    const port = slug ? this.runner.port(slug) : undefined;
    if (!port) return socket.destroy();
    const upstream = net.connect(port, "127.0.0.1", () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      upstream.write(lines.join("\r\n") + "\r\n\r\n");
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  };

  private clientIp(req: http.IncomingMessage): string {
    const socket = req.socket;
    return socket.remoteAddress?.replace(/^::ffff:/, "") ?? "";
  }
}

function proxy(req: http.IncomingMessage, res: http.ServerResponse, port: number, ip: string) {
  const headers: http.OutgoingHttpHeaders = {
    ...req.headers,
    "x-forwarded-for": [req.headers["x-forwarded-for"], ip].filter(Boolean).join(", "),
    "x-forwarded-proto": req.headers["x-forwarded-proto"] ?? (config.domain ? config.scheme : "http"),
    "x-forwarded-host": req.headers.host ?? "",
    "x-polymuse-proxy": "1"
  };
  const upstream = http.request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers }, (ur) => {
    const out: http.OutgoingHttpHeaders = { ...ur.headers };
    delete out.connection;
    delete out["keep-alive"];
    if (String(ur.headers["content-type"] ?? "").includes("text/event-stream")) {
      out["cache-control"] = "no-cache, no-transform";
      out["x-accel-buffering"] = "no";
    }
    res.writeHead(ur.statusCode ?? 502, out);
    ur.pipe(res);
  });
  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/html; charset=utf-8" });
      res.end(errorPage("The app isn't answering", "It may be restarting. Reload in a moment."));
    } else res.end();
  });
  req.pipe(upstream);
}

function proxyTo(req: http.IncomingMessage, res: http.ServerResponse, base: string, headers: Record<string, string>) {
  const target = new URL(req.url ?? "/", base);
  const upstream = http.request(
    { host: target.hostname, port: target.port, path: target.pathname + target.search, method: req.method, headers: { ...req.headers, ...headers } },
    (ur) => {
      const out: http.OutgoingHttpHeaders = { ...ur.headers };
      delete out.connection;
      res.writeHead(ur.statusCode ?? 502, out);
      ur.pipe(res);
    }
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "The workflow API is restarting." }));
  });
  req.pipe(upstream);
}

function html(res: http.ServerResponse, status: number, body: string) {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

function json(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

export type { WorkflowApi };
