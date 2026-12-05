---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

## Scope

Polymuse desktop IDE shell and the workflow editor inside it (apps/editor, rendered in apps/desktop). Mode: Operate.

## Task

Author functions in any Graftcode language, run one Gateway per module, see the functions appear as nodes, wire them, run them, and inspect every hop. Key states:
- service: starting, connected, degraded, failed, restarting
- node: pending, running, success, failed, blocked, cancelled
- run: success, partial, failed, cancelled
- empty project
- gg not installed

## Direction contract

THESIS: The category standard played straight: a VS Code/Zed-grade IDE frame with an n8n-grade canvas. It refuses quirk and ornament; distinction comes only from precision and density.

OWN-WORLD:
- Neutral dark greys in two layers: an editor ground plus a slightly cooler chrome.
- One blue accent, used for selection, focus and primary action only.
- Semantic state colours: green success, amber blocked or degraded, red failed.
- Per-language colours appear only as small identity marks.
- System UI sans for everything; a mono face for code and values.
- 1px borders, 4–6px radii, no glow, no gradients.

STORY: The user opens a project and sees modules and their Gateway status. They write or edit a function, save it, and watch it appear as a node. They wire it into a workflow, run it, and read results and failures per node.

FIRST VIEWPORT:
- Title bar.
- Activity bar on the left (Explorer, Services, Functions, Workflows), with the matching side panel.
- Centre: tabbed editor area, with the workflow canvas tab and code tabs side by side.
- Right: inspector.
- Bottom panel: Terminal, Output (Gateway logs), Run trace, Problems.
- Status bar: Gateway count and run state.
- The primary action is Run (Ctrl+Enter) in the canvas toolbar.

FORM: canon (category standard), user-chosen over roll seed:e9504df57353583b.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Craft bar

VS Code, Zed, n8n, Linear.
