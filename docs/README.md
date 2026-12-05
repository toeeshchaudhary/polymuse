# Polymuse documentation

This folder is the canonical design and engineering documentation for Polymuse. Product-facing
help also lives in the website guide (`home/app/guide/sections.tsx`); keep the two in step when a
user-visible workflow changes. The website also publishes this folder at `/docs` by reading these
Markdown files directly (`home/lib/docs.ts`), so these documents are already part of the site.

## Start here

| If you want to… | Read |
|---|---|
| Install, run the sample, understand the product | [`../README.md`](../README.md) |
| **Create nodes without Muse**, in any supported language | [`CREATING-NODES.md`](CREATING-NODES.md) |
| Understand discovery, execution, adapters and data flow | [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| See verified Graftcode Gateway 1.5.2 behaviour and runtime quirks | [`GRAFTCODE.md`](GRAFTCODE.md) |
| Run the 3-minute demo | [`DEMO.md`](DEMO.md) |
| Check what is built against the requirements | [`PRD.md`](PRD.md) |
| Understand Muse, the built-in coding agent | [`AGENT-PLAN.md`](AGENT-PLAN.md) |
| Put an app or workflow online (deploy, preview URLs, CLI) | [`DEPLOY.md`](DEPLOY.md) |
| Use VS Code extensions from Open VSX | [`EXTENSIONS.md`](EXTENSIONS.md) |
| Read product intent and users | [`../PRODUCT.md`](../PRODUCT.md) |
| Read the UI design system | [`../DESIGN.md`](../DESIGN.md) |

## Documentation map

### Product

- [`../PRODUCT.md`](../PRODUCT.md) — users, purpose, positioning, constraints, brand.
- [`../DESIGN.md`](../DESIGN.md) — UI foundations, layout, tokens and component rules.
- [`../README.md`](../README.md) — the public front door: features, quick start, desktop IDE,
  Muse, apps, commands, security, docs.
- [`PRD.md`](PRD.md) — requirements status. The original canonical PRD is not checked in; this file
  tracks the implemented state against it.

### Using Polymuse

- [`CREATING-NODES.md`](CREATING-NODES.md) — every manual way to get a node: project modules,
  repository services, existing MCP servers, workflow JSON, generated Grafts, native nodes. Includes
  the node contract and troubleshooting.
- [`DEMO.md`](DEMO.md) — demo runbook, live discovery and failure demonstration.
- [`EXTENSIONS.md`](EXTENSIONS.md) — Open VSX installation, supported contribution types, storage
  and trust boundary.
- Website guide (`../home/app/guide/sections.tsx`) — install, Muse, workflow apps, full-stack apps,
  manual workflows, project files, runtime requirements.
- Website docs (`../home/app/docs/`) — every Markdown file in this folder, published at `/docs`
  with a documentation sidebar.

### Engineering

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — package map, execution pipeline, adapters, data model,
  desktop IDE and current function sources.
- [`GRAFTCODE.md`](GRAFTCODE.md) — what Graftcode provides, verified per-runtime behaviour, MCP
  limitations and the wire convention.
- [`AGENT-PLAN.md`](AGENT-PLAN.md) — Muse design, model/provider decision, tools, trust model,
  milestones and testing.
- [`DEPLOY.md`](DEPLOY.md) — deployment plan: one `polymuse-deploy` container, a server URL + token
  in Settings, bundle upload, subdomain routing, the `polymuse` CLI and the in-app Deploy panel.

### Packages and services

- [`../packages/core`](../packages/core) — schema, validator, scheduler, resolver, executor,
  registries.
- [`../packages/integrations`](../packages/integrations) — MCP, Graft, native adapter and host
  protocol.
- [`../packages/persistence`](../packages/persistence) — IndexedDB, import/export, credentials.
- [`../packages/ide-protocol`](../packages/ide-protocol) — renderer ↔ Electron contract.
- [`../apps/desktop`](../apps/desktop) — Electron IDE, project/module/Gateway management, Muse,
  apps, extensions, terminal.
- [`../apps/editor`](../apps/editor) — React editor.
- [`../apps/execution-host`](../apps/execution-host) — generic WebSocket bridge and CLI.
- [`../packages/runtime`](../packages/runtime) — Electron-free lifecycle (module builds, gateways,
  app processes, workflow runner, project database/secrets/HTTP, workflow API) shared by the
  desktop, the CLI and the deploy server.
- [`../packages/deploy-client`](../packages/deploy-client) — bundle packing and the deploy-server
  HTTP/SSE client, shared by the desktop and the CLI (planned).
- [`../packages/cli`](../packages/cli) — the `polymuse` command: `serve` and `run` workflows
  locally, `deploy` to a server (see [`DEPLOY.md`](DEPLOY.md) §7).
- [`../services/deploy-server`](../services/deploy-server) — the deploy server container: build,
  run, route by subdomain, dashboard (planned, see [`DEPLOY.md`](DEPLOY.md)).
- [`../services/python-analytics/README.md`](../services/python-analytics/README.md),
  [`../services/typescript-transforms/README.md`](../services/typescript-transforms/README.md) —
  demo modules and how they are hosted.
- [`../Sample/README.md`](../Sample/README.md) and
  [`../apps/desktop/resources/sample/README.md`](../apps/desktop/resources/sample/README.md) —
  the bundled desktop sample.

## Source-of-truth order

When documents disagree, these win:

1. **Code and tests** — `packages/core`, `packages/integrations`, `apps/desktop`, `apps/editor`.
2. **Verified runtime facts** — `docs/GRAFTCODE.md` (observed against real `gg` 1.5.2).
3. **This documentation set** — update it when behaviour changes.
4. **Website guide and `/docs`** — user-facing renderings of the same behaviour, not a separate
   source.

## Keeping docs current

A pull request that changes one of these must update the matching document:

| Change | Update |
|---|---|
| A new language template, build step or Gateway flag | `GRAFTCODE.md`, `CREATING-NODES.md`, website **Runtime requirements** |
| A new node source, discovery rule or port rule | `CREATING-NODES.md`, `ARCHITECTURE.md` |
| A new Muse tool or provider | `AGENT-PLAN.md`, `README.md`, website **Build with Muse** |
| A new app/extension capability | `README.md`, `EXTENSIONS.md` when relevant, website guide |
| A new package or service | `ARCHITECTURE.md`, `README.md` repository map, this index |
| A new npm script or command | `README.md`, `CREATING-NODES.md` when it affects manual runs |
| A materially different product capability | `PRD.md` status table |

## Verification baseline

- Graftcode Gateway **1.5.2**, all seven language templates verified end to end by
  `node apps/desktop/scripts/smoke.mjs`.
- Engine, schema, discovery, wire convention and persistence covered by `bun run test`.
- Browser flows covered by `bun e2e`.
- Muse loop covered by `node apps/desktop/scripts/muse-smoke.mjs` (scripted model, no key).
- Full-stack and workflow-backend Muse paths covered by the matching desktop smoke scripts.

Run the relevant smoke test before claiming a runtime or integration works; see the README command
list.
