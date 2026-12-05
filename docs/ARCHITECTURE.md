# Architecture

```
┌──────────────────────── apps/editor (React, React Flow, zustand) ────────────────────────┐
│  canvas · node library · inspector · console · palette        stores/  (UI state only)   │
│                         │ lib/runtime.ts: registries, sessions, adapters                  │
└─────────────────────────┼────────────────────────────────────────────────────────────────┘
                          ▼
┌──────── packages/core (no React, no transport) ────────┐   ┌── packages/integrations ──────┐
│ schema/   types · zod · type compatibility             │   │ mcp/   client · discovery ·    │
│ graph/    validator · Kahn topology · Scheduler        │◄──│        normalisation · adapter │
│ execution/ resolver · executor · event bus · results   │   │ graft/ config · adapter        │
│ registry/ functions (with re-binding) · services       │   │ local/ native nodes · adapter  │
└────────────────────────────────────────────────────────┘   │ host/  WS protocol · client    │
                                                             └──────────────┬─────────────────┘
                     direct (CORS) ┌─────────────────────────────────────────┤ via host (WS)
                                   ▼                                         ▼
                       Graftcode Gateway /mcp            apps/execution-host (127.0.0.1:7077)
                                                         MCP sessions · installed Grafts · CLI
                                                                     │
                                       ┌─────────────────────────────┼──────────────────────┐
                                       ▼                             ▼                      ▼
                             gg python-analytics           gg typescript-transforms   generated Graft
                             :8101/mcp                     :8102/mcp                  → ws://:8002/ws
```

## Execution

1. `validateWorkflow` checks duplicates, dangling edges, cycles, conflicting inputs, port types (structural
   errors reject the run) and unresolved functions / missing inputs / bad literals (these fail only that node).
2. `Scheduler` keeps per-node dependency counts; ready nodes are taken in original order. `concurrency` is
   1 by default and can be raised without changing the workflow format.
3. For each node: resolve inputs (connected → literal → default, optional `propertyPath`), validate them
   against the parameter schema, invoke the adapter matching `def.invocation`, race it against the timeout
   and cancellation, and store the result (outputs over 1 MB are rejected).
4. A failure marks the node's downstream closure `blocked`. The run ends `success`, `partial`, `failed` or
   `cancelled`.
5. Every transition is published on the `EventBus`. The editor, CLI and tests all subscribe to the same
   events.

## Adapters

```ts
interface InvocationAdapter {
  kind: "mcp" | "graft" | "local";
  invoke(def, inputs, ctx): Promise<WorkflowValue | InvocationOutcome>;
}
```

- `McpInvocationAdapter`: `tools/call` with named args. The result is normalised: structured content first,
  then JSON text, then plain text. `isError` becomes `TOOL_ERROR`; binary content is rejected.
- `GraftInvocationAdapter`: positional args in declared parameter order, invoked where the package lives (the
  host).
- `LocalInvocationAdapter`: native input, utility and output nodes.

## Function sources

A node is always a `FunctionDefinition`; the editor never has a second, hand-written node registry.
The four sources are:

| Source | `serviceId` | `invocation` | Produced by |
|---|---|---|---|
| Project module Gateway | `mod:<module>` | `mcp` | Desktop `gateways.ts` after build/start; MCP `tools/list` |
| External MCP server | `svc_…` | `mcp` | *Connect MCP service* → `McpConnection` → `tools/list` |
| Generated Graft | from `graft.config.json` | `graft` | `GraftManager` loading the package; methods from config or reflection |
| Polymuse built-ins | `polymuse.native` | `local` | `packages/integrations/src/local/functions.ts` |

Normalisation (`packages/integrations/src/mcp/normalization.ts`) turns JSON Schema into typed ports,
unwraps `{ value }` / `{ result }` outputs, detects scalar-only schemas, and applies the JSON-text
wire convention. `FunctionRegistry.resolve` re-binds nodes by method-name tail when a Gateway's tool
names change. Manual creation routes, the node contract and troubleshooting are in
[`CREATING-NODES.md`](CREATING-NODES.md).

## Data model

See `packages/core/src/schema/types.ts`, which follows PRD §11. A workflow JSON stores graph, function
references (`serviceId::remoteName`), literals, layout and service definitions. Secrets are never stored:
`credentialReference` is an opaque key into a local store and is stripped on export.

## Desktop IDE (`apps/desktop`)

```
Electron main ──────────────────────────────────────────────┐
  project.ts     folder = project: polymuse.json, sandboxed fs, recursive watch
  languages.ts   per-language scaffold / toolchain check / build / gg --modules target
  gateways.ts    one gg per module: free ports (8101+/8001+), build, spawn (cwd .polymuse/run/<m>),
                 MCP-initialize readiness, debounced restart on save, process-tree kill
  host.ts        the same execution host as apps/execution-host, embedded on a random port
  workflow-api.ts  private HTTP API a full-stack app uses to run project workflows
  muse/          built-in coding agent: model client, tools, sessions, snapshots, app templates
  apps.ts        full-stack app lifecycle (install, dev server, preview, logs)
  extensions/    Open VSX download, validation, themes and snippets
  pty.ts         node-pty shells (bundled ConPTY on Windows)
        │ IPC (typed in packages/ide-protocol, exposed as window.polymuse by a sandboxed preload)
Renderer = apps/editor, served from polymuse://app
  module Gateways appear as services "mod:<module>"; when a Gateway's generation bumps
  (restart after save) the renderer re-discovers its functions and re-binds nodes.
  Muse writes the same project files, workflows and app folders through the same IPC services.
```

The renderer still runs in a plain browser (`pnpm dev`); desktop-only views (Explorer, Workflows, Output,
Terminal, Preview, Extensions) hide themselves when `window.polymuse` is absent.

## Documentation map

- [`README.md`](README.md) — documentation index and maintenance rules.
- [`CREATING-NODES.md`](CREATING-NODES.md) — manual routes from source code to nodes.
- [`GRAFTCODE.md`](GRAFTCODE.md) — verified `gg` behaviour, MCP limits, wire convention.
- [`AGENT-PLAN.md`](AGENT-PLAN.md) — Muse architecture, tools, trust and model provider.
- [`EXTENSIONS.md`](EXTENSIONS.md) — Open VSX support and storage.
- [`PRD.md`](PRD.md) — implementation status.
