# ◈ POLYMUSE

**Different languages. One canvas. Infinite possibilities.**

> Built with Graftcode and EtriqAi for the Build Without APIs Hackathon.

Polymuse is a node-based visual programming environment where the unit of composition is a **function**, not
an API endpoint. Python, TypeScript (and any other Graftcode runtime) functions are hosted by
**Graftcode Gateway**, discovered over **MCP**, turned into nodes automatically, wired together on a canvas and
executed by a dependency-aware engine, without writing a single REST endpoint, gRPC service or client.

```
Native source code → Graftcode Gateway → callable functions → Polymuse node registry → visual workflow → execution engine
```

![demo workflow: Python statistics → TypeScript risk scoring → report](docs/demo.png)

## What it does

| | |
|---|---|
| **Discover** | Point at a Gateway's `/mcp` endpoint → `tools/list` → every exposed static method becomes a typed node. Add a function to the Python module, restart its Gateway, hit refresh: it appears. |
| **Compose** | Drag nodes, connect ports. Connections are type-checked (`integer → number` ok, `string → number[]` rejected), cycles and double-wired inputs are refused, nested fields can be picked per edge (`stats.mean`). |
| **Execute** | Kahn-scheduled DAG execution. Inputs resolve *connected > literal > default*, values are validated against schemas before invocation, failures block only their downstream, independent branches keep running. Timeouts, idempotent-only retries, cancellation. |
| **Inspect** | Per node: resolved inputs, output, duration, attempts, error code, and the raw MCP/Graft response. Filterable execution trace, live problems panel. |
| **Mix transports** | The same graph calls Python via **Graftcode MCP**, TypeScript via a **generated Graft** (Hypertube) *and* TypeScript via MCP. The engine only sees an `InvocationAdapter`. |
| **Keep it** | Local-first IndexedDB workspaces, autosave, templates, JSON import/export (validated, credentials stripped), undo/redo, copy/paste, auto-layout, command palette, headless CLI runner. |

## Quick start

Requirements: Node 22+, [Bun](https://bun.sh) 1.4+, Python 3.11+, [uv](https://docs.astral.sh/uv/) and, for the real path, Graftcode Gateway `gg`
([releases](https://github.com/grft-dev/graftcode-gateway/releases)).

```bash
bun setup                       # install + build the TS module
```

**1. Host the modules with Graftcode** (pick one)

```bash
export GC_PROJECT_KEY=...        # from the Graftcode portal: stable URLs. Never commit it.
./scripts/start-services.sh      # or scripts/start-services.ps1 on Windows, or: docker compose up
```

| Module | MCP | Graft WebSocket | Vision |
|---|---|---|---|
| `services/python-analytics` | http://localhost:8101/mcp | ws://localhost:8001/ws | http://localhost:8001/GV |
| `services/typescript-transforms` | http://localhost:8102/mcp | ws://localhost:8002/ws | http://localhost:8002/GV |

No `gg` on this machine? `bun dev:shims` starts **dev stand-ins** on the same ports. They reflect the same
modules into MCP so you can work on Polymuse itself. They are clearly labelled and are *not* Graftcode.

**2. Verify the integration chain** (PRD §21.4): run this before trusting the UI.

```bash
bun smoke
#  ✓ Python calculate_average([100,200,300]) = 200          (Graftcode MCP)
#  ✓ Graft calculateRiskScore(2, 8) = 25 → classifyRisk = HIGH (generated Graft)
#  ✓ TypeScript formatCurrency(200, INR) = ₹200.00          (Graftcode MCP)
```

**3. Run the editor**

```bash
bun host          # generic execution host: ws://127.0.0.1:7077   (bun host:dev = dev graft stand-in)
bun dev           # http://127.0.0.1:5173
```

The *Transaction analysis* template loads on first start. Press **Ctrl+Enter**.

**Headless:** the same engine runs without a browser:

```bash
bun run-workflow examples/transaction-analysis.json
```

## Desktop IDE

`apps/desktop` is Polymuse as an Electron IDE: you write the functions **and** wire them, in one window.

- **Projects are folders.** `polymuse.json` lists modules; `modules/<name>/` holds plain code; workflows are
  `workflows/*.polymuse.json`, so they live in git next to the code.
- **Modules in any Gateway language.** *New module* scaffolds Python, TypeScript, JavaScript, Java, C#, PHP or
  Ruby, all verified end to end on `gg` 1.5.2. Every public static method becomes a node. Toolchains installed
  while the IDE is open are picked up without a restart (Windows PATH is re-read from the registry).
- **One Gateway per module, managed for you.** Polymuse builds the module (esbuild for TS, `javac -parameters` +
  jar for Java, `dotnet build` for C#), starts `gg` on free ports, waits for MCP, discovers the functions, and restarts the Gateway when
  you save. No `gg`? *Install Graftcode Gateway* downloads the latest release.
- **IDE basics.** Monaco code editor with tabs, file explorer, integrated terminal (node-pty), Gateway output,
  run trace, problems, command palette (Ctrl+K), resizable panes, keyboard-first.

### Coding without Muse

Muse is optional. The manual path is four concrete routes, all documented in
[`docs/CREATING-NODES.md`](docs/CREATING-NODES.md):

- **Write a function in a project module.** *New module* → add a public static method → save. The
  module is built, its Gateway restarts, MCP discovery runs and the method appears as a node. No
  endpoint, schema, client or node-registration code. Works for Python, TypeScript, JavaScript,
  Java, C#, PHP and Ruby.
- **Connect any MCP server.** *Connect MCP service* → endpoint → every `tools/list` tool becomes a
  node. The server does not have to be a Polymuse module, and Graftcode is not required.
- **Edit or generate workflow JSON.** `workflows/*.polymuse.json` stores function ids, literals,
  edges and layout; `bun run-workflow` executes it headlessly.
- **Use a generated Graft (optional).** The same functions over a typed Hypertube transport, when
  its package is installed in the execution host.

`CREATING-NODES.md` also has the node contract per language, the JSON-text wire convention,
identity rules and a troubleshooting table.

### Muse, the built-in agent

Describe what you want ("a web app that scores payments with my transaction-analysis workflow") and Muse
writes modules, wires workflows, runs them on the real Gateways and reports back. It shows a diff of every
change and can undo a whole turn. Muse speaks to any OpenAI-compatible endpoint: open its settings, choose
a preset (or *Custom*), and enter the base URL, model and API key. The key is stored with Electron
`safeStorage`, never in a project file.

### Workflows as an app's back end

Muse can build full-stack apps (React + Express + SQLite) under `apps/<name>/`. An app calls a workflow with
`runWorkflow("transaction-analysis", { values })` through its `/api/workflows` route, so the canvas is the
back end. Each call appears in the run trace, and the Preview tab shows the app next to your code.

### Output you can read

Any value renders as an image, an interactive Plotly chart, a table or JSON, in output nodes, the inspector
and Muse's tool calls. A Python function that returns `fig.to_json()` draws an interactive plot.

```bash
bun run --filter @polymuse/editor build     # renderer
bun run --filter @polymuse/desktop build    # main + preload
bun run --filter @polymuse/desktop start    # opens the IDE; "Open the sample project" to try it
bun run --filter @polymuse/desktop dist     # Windows installer (NSIS) in apps/desktop/dist-installer/
bun run --filter @polymuse/desktop dist:linux   # AppImage + tar.gz (build on Linux; node-pty is native).
node apps/desktop/scripts/smoke.mjs                   # real-gg smoke test: sample, gateways, run, code tab, terminal, 5 languages
node apps/desktop/scripts/muse-smoke.mjs              # Muse against a scripted mock model (no key needed)
node apps/desktop/scripts/fullstack-smoke.mjs         # Muse builds, runs and previews a full-stack app (needs network)
node apps/desktop/scripts/workflow-backend-smoke.mjs  # an app whose back end is a workflow
```

Every push to `main` builds and publishes a patch release on GitHub with the
Windows x64 installer and Linux x64 AppImage and archive. The Desktop release
workflow starts at `v0.3.1` and uses the workflow run number for the patch so
rerunning a failed build keeps the same version. Local builds use the version
in `apps/desktop/package.json`.

| Shortcut | |
|---|---|
| Ctrl+Enter | Run the workflow |
| Ctrl+S | Save file / workflow (saving module code restarts its Gateway) |
| Ctrl+K | Command palette |
| Ctrl+Shift+E / G / F / W | Explorer / Services / Functions / Workflows |
| Ctrl+` | Terminal · Ctrl+J panel · Ctrl+B side bar · Ctrl+Shift+N new module |

## Generated Graft setup

1. Open Vision for the Node gateway (`http://localhost:8002/GV`), copy the **exact** npm install command, run it
   inside `apps/execution-host/`.
2. `cp apps/execution-host/graft.config.example.json apps/execution-host/graft.config.json` and fill in the
   package name and export **from Vision**. Do not guess them.
3. `bun host`. The host logs `graft svc-transforms-graft … OK (3 methods)`.

If the Graft can't be verified on the day, the demo still runs MCP-only: swap the three Graft nodes for the
identically named MCP nodes from *TypeScript Transforms* (PRD §21.4 fallback).

## Repository

```
apps/desktop           Electron IDE: projects, module scaffolds + builds, Gateway manager, terminal, embedded host
apps/editor            React + React Flow + Monaco renderer (runs in Electron or a plain browser)
apps/execution-host    generic WS bridge: MCP sessions + installed Grafts, CLI runner. No per-function endpoints
packages/core          types, zod schemas, validator, Kahn scheduler, resolver, executor, registries (no React)
packages/integrations  MCP client/discovery/normalisation, Graft + local adapters, host protocol
packages/persistence   IndexedDB workspaces, sanitised import/export, local credential store
packages/ide-protocol  typed bridge between the renderer and the Electron main process
services/              plain business logic: python-analytics, typescript-transforms (+ dev stand-ins)
examples/              transaction-analysis.json, statistics-pipeline.json (generated by scripts/build-examples.ts)
infrastructure/        gateway CORS config, gg Dockerfiles
e2e/                   Playwright suite (starts gateways, host, editor)
```

## Tests

```bash
bun run test    # 48 unit/integration tests: validator, scheduler, resolver, executor, normalisers, wire convention, persistence
bun e2e         # 6 Playwright flows: discover+run, inspector, drag/connect/undo, gateway failure, export/import, reload
bun run typecheck
```

## Security

- Gateway project keys and AI keys live in env vars only; the editor build only exposes `POLYMUSE_PUBLIC_*`.
- Exports drop credential references, URL userinfo, secret-looking query params and parameters.
- Imports are size-capped and schema-validated before they touch the editor.
- The execution host binds to `127.0.0.1`, accepts only allow-listed browser origins, connects only to
  allow-listed hosts (`POLYMUSE_ALLOWED_HOSTS`) and only calls methods declared in `graft.config.json`.
- MCP tool descriptions are treated as untrusted text. Retries are off unless a function is idempotent.
- Graftcode does not authenticate runtime calls by itself: keep Gateways on localhost / isolated networks.

## Docs

[`docs/README.md`](docs/README.md) is the documentation index.

[`docs/CREATING-NODES.md`](docs/CREATING-NODES.md) · [`docs/GRAFTCODE.md`](docs/GRAFTCODE.md) ·
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/DEMO.md`](docs/DEMO.md) ·
[`docs/PRD.md`](docs/PRD.md) · [`docs/AGENT-PLAN.md`](docs/AGENT-PLAN.md) ·
[`docs/EXTENSIONS.md`](docs/EXTENSIONS.md)

MIT licensed.
