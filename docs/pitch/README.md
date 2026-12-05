# Polymuse pitch deck

The Build Without APIs hackathon deck: eleven slides, a 2:55 core path and two
optional slides. It is generated, so edit the source rather than the
slides.

```bash
pnpm install     # once, in this folder
pnpm build       # writes Polymuse-pitch.pptx
```

`build-deck.cjs` carries every slide and its speaker notes. `SPEAKER-NOTES.md`
is the full run sheet, demo choreography and Q&A prep. The visual system is the
product's own (see `../../DESIGN.md`):

- `#1f1f1f` ground, `#181818` chrome, `#202020` raised surfaces, `1px` `#2b2b2b` borders.
- One blue, `#0078d4`, for the Run action and selection-level emphasis only.
- Language colours appear as 8px dots, never as fills.
- Segoe UI for prose, Consolas for code, identifiers and values.
- No shadows, gradients or glows.

`assets/canvas-grid.png` is the dot grid from the workflow canvas, used as the
ground for the title and closing slides. `../demo.png` is the real workflow
screenshot embedded on the demo slide.

When the UI changes, re-shoot `docs/demo.png` at 1680×980 from the running app:
open `transaction-analysis`, run it once, and select `Detect Outliers` so the
inspector shows the `[15,000]` result. The slide does not crop or stretch it.
