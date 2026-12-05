# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Ships as a desktop app: an Electron shell, `apps/desktop`, around the web editor, `apps/editor`. The design language is the same on every OS.)

## Users

- **Developers** who own functions in several languages (Python, TypeScript/JavaScript, Java, .NET, …). They want to write a function and compose it with the others without building APIs, schemas or clients. Long sessions; keyboard-heavy.
- **Technical non-coders** (analysts, ops) who wire existing functions together on the canvas, run them and read the results, while developers write the functions.
- Hackathon judges watching a 3-minute demo are the first audience, but not the design target.

## Product Purpose

Polymuse is a visual IDE where the unit of composition is a **function**, not an API endpoint. You write a function in any Graftcode-supported language inside the IDE. Graftcode Gateway hosts it unchanged, and Polymuse discovers it over MCP and turns it into a typed node. You wire nodes into a DAG and run it, then inspect every hop. Success means getting from "new function" to "running in a cross-language workflow" without writing glue code.

## Positioning

The function is the unit. Nodes are real functions in real languages, discovered live from Graftcode Gateway. Saving code in the IDE re-discovers it as a node. n8n, Node-RED and Blueprints compose pre-built integrations or same-runtime blocks; Polymuse composes the user's own code across runtimes.

## Operating Context

- **Desktop IDE.** The parts are:
  - a project folder of modules, one folder per module and language
  - a code editor and file tree
  - a service manager that starts one Graftcode Gateway (`gg`) per module
  - the workflow canvas
  - an inspector, an execution console and a terminal
- **Gateways are local.** Each `gg` serves MCP at `/mcp`. A local execution host bridges the UI to the MCP sessions and to installed Grafts.
- **Two ways to work:** writing a function, saving it and watching it appear as a node; or loading a workflow, running it and inspecting failures.

## Capabilities and Constraints

- Languages are whatever Graftcode Gateway 1.5 hosts:
  - python
  - nodejs (TypeScript compiled to JS)
  - java/jvm
  - netcore/clr
  - php
  - ruby

  A language works only when its runtime is installed.
- Gateway 1.5's MCP carries scalars only. Collections cross as JSON text, and Polymuse encodes and decodes them (the wire convention, in docs/GRAFTCODE.md).
- Engine:
  - Kahn-scheduled DAG
  - inputs resolve as connected > literal > default
  - runtime type validation
  - failures block only downstream nodes
  - timeouts, idempotent-only retries, cancellation
- Persistence is local-first (IndexedDB workspaces, JSON import/export with credentials stripped).
- Terminology: service (a hosted module), function, node, port, edge, run, trace, Graft.
- Undecided: whether generated Grafts (Hypertube) ship in v1. That path is unverified against real `gg`.

## Brand Commitments

- Name **Polymuse**, the **◈** mark, and the tagline "Different languages. One canvas."
- **Standing preference: the category standard, played straight.** In Impeccable's 2026-12-03 direction round the user chose the familiar IDE world over the rolled directions. The craft bar is **VS Code, Zed, n8n and Linear**: match their layout conventions and polish, with no smuggled quirks.

## Evidence on Hand

- Demo modules: `services/python-analytics`, `services/typescript-transforms`.
- Demo workflows: `examples/transaction-analysis.json`, `examples/statistics-pipeline.json`. Real dataset: `examples/datasets/transactions.json`.
- Verified against real Graftcode Gateway 1.5.2 (smoke test plus the full transaction workflow).
- No users, testimonials or benchmarks exist. Do not invent them.

## Product Principles

1. **The function is the unit.** Code, node and run are one object seen three ways, never three separate artefacts.
2. **Honest execution.** Every hop is inspectable, and a partial or failed run is never shown as success.
3. **Zero glue.** Anything the user would otherwise hand-write (endpoints, schemas, clients) is Polymuse's or Graftcode's job.
4. **Calm for long sessions.** The tool recedes and the user's code and data lead.

## Accessibility & Inclusion

- Keyboard-first: every action is reachable from the keyboard, and the command palette is the primary entry point.
- WCAG AA contrast for all text and status colours. Status is never conveyed by colour alone.
- Long-session comfort: dark-first, low glare, dense but calm. Respect `prefers-reduced-motion`.
