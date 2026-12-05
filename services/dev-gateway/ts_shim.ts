/**
 * DEV STAND-IN for Graftcode Gateway (Node). NOT part of the Graftcode path.
 *
 * Use it only when `gg` is not installed (CI, quick UI work). Like Gateway, it reflects
 * the public static methods of a built CommonJS module into MCP tools (Streamable HTTP
 * at /mcp). There is no per-function code here.
 *
 * It mirrors Gateway 1.5's observed Node behaviour: every parameter and result is
 * advertised as ["string","integer","number"] and results come back as
 * structuredContent { value }, so Polymuse exercises the same JSON-text wire convention.
 *
 *   tsx services/dev-gateway/ts_shim.ts --package services/typescript-transforms --port 8102
 *
 * With the real Gateway instead:  gg ./services/typescript-transforms/package.json
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};

const pkgDir = path.resolve(arg("package", "services/typescript-transforms")!);
const port = Number(arg("port", "8102"));
const allowedOrigins = (arg("cors", "http://localhost:5173,http://127.0.0.1:5173") ?? "").split(",");

const pkg = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8"));
const mainPath = path.join(pkgDir, pkg.main ?? "index.js");
const dtsPath = path.join(pkgDir, pkg.types ?? pkg.main.replace(/\.js$/, ".d.ts"));

// --- reflect signatures from the .d.ts (names and order only, like Gateway) ----------
const GG_UNKNOWN = { type: ["string", "integer", "number"] };

interface ToolSpec {
  className: string;
  name: string;
  params: { name: string; type: string; optional: boolean }[];
  returns: string;
  doc?: string;
}

function reflect(dts: string): ToolSpec[] {
  const specs: ToolSpec[] = [];
  const classRe = /export declare class (\w+)\s*\{([\s\S]*?)\n\}/g;
  for (const cm of dts.matchAll(classRe)) {
    const [, className, body] = cm;
    const methodRe = /(?:\/\*\*([\s\S]*?)\*\/\s*)?static (\w+)\(([^)]*)\):\s*([^;]+);/g;
    for (const mm of body.matchAll(methodRe)) {
      const [, doc, name, paramStr, returns] = mm;
      if (name.startsWith("_")) continue;
      const params = paramStr
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => {
          const [n, ...rest] = p.split(":");
          return { name: n.replace("?", "").trim(), optional: n.includes("?"), type: rest.join(":").trim() };
        });
      specs.push({ className, name, params, returns: returns.trim(), doc: doc?.replace(/^\s*\*\s?/gm, "").trim() });
    }
  }
  return specs;
}

const require = createRequire(import.meta.url);
const mod = require(mainPath) as Record<string, Record<string, (...a: unknown[]) => unknown>>;
const specs = reflect(readFileSync(dtsPath, "utf8"));
for (const s of specs) console.log(`  tool  ${s.className}.${s.name}(${s.params.map((p) => `${p.name}: ${p.type}`).join(", ")}): ${s.returns}`);

function makeServer() {
  const server = new Server({ name: "polymuse-dev-node", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: specs.map((s) => ({
      name: s.name,
      description: s.doc || `${s.className}.${s.name}`,
      inputSchema: {
        type: "object" as const,
        properties: Object.fromEntries(s.params.map((p) => [p.name, GG_UNKNOWN])),
        required: s.params.filter((p) => !p.optional).map((p) => p.name)
      },
      outputSchema: { type: "object" as const, properties: { value: GG_UNKNOWN }, required: ["value"] }
    }))
  }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const spec = specs.find((s) => s.name === req.params.name);
    if (!spec) return { isError: true, content: [{ type: "text", text: `Unknown tool ${req.params.name}` }] };
    const a = (req.params.arguments ?? {}) as Record<string, unknown>;
    try {
      const value = await mod[spec.className][spec.name](...spec.params.map((p) => a[p.name]));
      if (value !== null && typeof value === "object") {
        // Gateway 1.5 cannot carry collections over MCP either.
        return { content: [{ type: "text", text: "<unsupported value>" }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: { value } };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
  return server;
}

createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type,authorization,mcp-protocol-version,mcp-session-id,last-event-id");
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id,MCP-Protocol-Version");
  }
  if (req.method === "OPTIONS") return void res.writeHead(204).end();
  if (!req.url?.startsWith("/mcp")) return void res.writeHead(404).end();
  if (req.method !== "POST") return void res.writeHead(405).end();
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return void res.writeHead(400).end();
  }
  // Stateless: a fresh server + transport per request.
  const server = makeServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}).listen(port, "127.0.0.1", () => {
  console.log(`[dev-gateway:node] ${specs.length} tools  ->  http://127.0.0.1:${port}/mcp  (DEV STAND-IN, not Graftcode)`);
});
