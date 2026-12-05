import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { ResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { PolymuseError } from "@polymuse/core";
import type { McpCallResultLike, McpToolLike } from "./normalization";

/** Minimal surface Polymuse needs from an MCP session. Implemented directly (this
 *  file) or proxied through the execution host (../host/host-client.ts). */
export interface McpSession {
  readonly url: string;
  listTools(): Promise<McpToolLike[]>;
  callTool(
    name: string,
    args: Record<string, unknown>,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<McpCallResultLike>;
  ping(): Promise<void>;
  close(): Promise<void>;
  readonly serverInfo?: { name?: string; version?: string };
  readonly transport?: string;
}

export interface McpConnectOptions {
  headers?: Record<string, string>;
  clientName?: string;
}

/**
 * Direct MCP connection using the official TypeScript SDK. Works in Node and in the
 * browser (browser needs Gateway CORS: see docs/GRAFTCODE.md). Tries Streamable HTTP
 * first, then falls back to legacy SSE.
 */
export class McpConnection implements McpSession {
  private client: Client;
  serverInfo?: { name?: string; version?: string };
  transport?: string;

  private constructor(public readonly url: string, client: Client) {
    this.client = client;
  }

  static async connect(url: string, opts: McpConnectOptions = {}): Promise<McpConnection> {
    const endpoint = new URL(url);
    const requestInit: RequestInit | undefined = opts.headers ? { headers: opts.headers } : undefined;
    const make = () => new Client({ name: opts.clientName ?? "polymuse", version: "0.1.0" });

    const errors: string[] = [];
    try {
      const client = make();
      await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit }));
      const c = new McpConnection(url, client);
      c.transport = "streamable-http";
      c.serverInfo = client.getServerVersion();
      return c;
    } catch (e) {
      errors.push(`streamable-http: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const client = make();
      await client.connect(new SSEClientTransport(endpoint, { requestInit }));
      const c = new McpConnection(url, client);
      c.transport = "sse";
      c.serverInfo = client.getServerVersion();
      return c;
    } catch (e) {
      errors.push(`sse: ${e instanceof Error ? e.message : String(e)}`);
    }
    throw new PolymuseError("CONNECTION_FAILED", `Could not connect to ${url} (${errors.join("; ")})`);
  }

  async listTools(): Promise<McpToolLike[]> {
    const tools: McpToolLike[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const r = await this.client.listTools(cursor ? { cursor } : undefined);
      tools.push(...(r.tools as McpToolLike[]));
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    return tools;
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {}
  ): Promise<McpCallResultLike> {
    try {
      return (await this.client.callTool({ name, arguments: args }, undefined, {
        signal: opts.signal,
        timeout: opts.timeoutMs
      })) as McpCallResultLike;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/fetch failed|ECONNREFUSED|Failed to fetch|NetworkError/i.test(msg)) {
        throw new PolymuseError("SERVICE_UNAVAILABLE", `Service at ${this.url} is unreachable: ${msg}`);
      }
      throw new PolymuseError("INVOCATION_FAILED", msg);
    }
  }

  async ping(): Promise<void> {
    // Graftcode Gateway answers ping with {"status":"ok"}; the SDK's client.ping() validates
    // against a strict empty schema and throws on the extra key. Any result means alive.
    await this.client.request({ method: "ping" }, ResultSchema);
  }

  async close(): Promise<void> {
    await this.client.close().catch(() => undefined);
  }
}
