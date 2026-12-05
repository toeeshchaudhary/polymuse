# Polymuse PRD

The full product requirements document (v1.0, 3 Dec 2026) is the source of this implementation.
Paste the canonical copy here before publishing the repository.

## Implementation status vs. PRD

| Area | Status |
|---|---|
| §7.1 Workspaces: create, rename, local store, import/export, multiple saved, autosave, templates, duplicate | done |
| §7.2 Service manager: register MCP, test, discover, display, disconnect, refresh, detect unavailable, Grafts, auth header | done (SC09 auto gateway discovery: not done) |
| §7.3 Discovery → normalised FunctionDefinition (unknown output kept as unknown) | done |
| §7.4 Editor: canvas, DnD, connect, delete, zoom, select, params, multi-select, undo/redo, auto-layout, minimap, copy/paste, shortcuts | done (grouping/subgraphs P2: not done) |
| §7.5 Inspector incl. run-single-node | done |
| §7.6 Execution console with node/severity/language/run filters | done |
| §7.7 Persistence, unresolved nodes kept and marked | done |
| §10 Graftcode MCP + generated Graft + host fallback | built; real `gg` path pending verification (see GRAFTCODE.md) |
| §12 Engine: validation, Kahn scheduling, resolution, adapters, lifecycle, error propagation, timeouts, retries, cancellation, optional parallelism | done, unit-tested |
| §13 Schema + result normalisation | done, unit-tested |
| §14 Python + TypeScript modules, native nodes | done (Java module: README only, P2) |
| §15 Transaction demo, live discovery, failure demo | done |
| §16 AI copilot | not built (P2, cut first per §22.1) |
| §19 Security | done (see README) |
| §21 Unit, integration, E2E, smoke test | done |
