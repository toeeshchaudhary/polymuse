/*
 * Polymuse hackathon pitch deck.
 *
 * Built from the project's own design system (DESIGN.md): neutral two-layer
 * dark chrome, one rationed blue, semantic status colours, language identity
 * dots no larger than 8px, Segoe UI for prose and a mono face for anything the
 * machine owns. No shadows, no gradients, no glow.
 *
 *   pnpm --dir docs/pitch install      # once
 *   pnpm --dir docs/pitch build        # writes Polymuse-pitch.pptx
 */
const pptxgen = require("pptxgenjs");

/* ── tokens (DESIGN.md) ─────────────────────────────────────────────────── */
const GROUND = "1F1F1F";
const CHROME = "181818";
const RAISED = "202020";
const SLATE = "2B2B2B";
const BORDER = "2B2B2B";
const BORDER_STRONG = "3C3C3C";
const TEXT = "CCCCCC";
const BRIGHT = "E7E7E7";
const MUTED = "9D9D9D";
const FAINT = "8B8B8B";
const ACCENT = "0078D4";
const ACCENT_TEXT = "4DAAFC";
const SUCCESS = "3FB950";
const WARN = "D29922";
const ERROR = "F85149";
const PYTHON = "E5C07B";
const TYPESCRIPT = "3178C6";
const JAVA = "D07A2C";
const CSHARP = "9B4F96";
const PHP = "8892BF";
const RUBY = "CC342D";
// code syntax (verbatim from the editor theme)
const CODE_KEYWORD = "569CD6";
const CODE_STRING = "CE9178";
const CODE_IDENT = "9CDCFE";
const CODE_NUMBER = "B5CEA8";

const SANS = "Segoe UI";
const MONO = "Consolas";

const M = 0.85;              // page margin
const CW = 13.333 - 2 * M;   // content width
const RIGHT = 13.333 - M;    // right edge

/* ── presentation ───────────────────────────────────────────────────────── */
const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.title = "Polymuse — Different languages. One canvas.";
pres.subject = "Visual polyglot programming powered by Graftcode";
pres.author = "Polymuse";
pres.company = "Polymuse";
pres.theme = { headFontFace: SANS, bodyFontFace: SANS, lang: "en-US" };

const NO_SHADOW = { type: "none" };

/* ── primitives ─────────────────────────────────────────────────────────── */
const text = (s, value, x, y, w, h, opts = {}) =>
  s.addText(value, {
    x, y, w, h, margin: 0, fontFace: SANS, color: TEXT, valign: "top",
    shadow: NO_SHADOW, ...opts,
  });

const rule = (s, x, y, w, color = BORDER, width = 0.75) =>
  s.addShape(pres.ShapeType.line, {
    x, y, w, h: 0,
    line: { color, width },
    fill: { color: GROUND },
    shadow: NO_SHADOW,
  });

const dot = (s, x, y, color, d = 0.085) =>
  s.addShape(pres.ShapeType.ellipse, {
    x, y, w: d, h: d,
    fill: { color },
    line: { color, width: 0 },
    shadow: NO_SHADOW,
  });

const edge = (s, x1, y1, x2, y2, color = BORDER_STRONG) =>
  s.addShape(pres.ShapeType.line, {
    x: x1, y: y1, w: x2 - x1, h: y2 - y1,
    line: { color, width: 1, endArrowType: "triangle" },
    shadow: NO_SHADOW,
  });

/* A function node exactly as the canvas draws it: raised surface, 1px border,
 * a language dot, the function name in mono. */
function node(s, { x, y, w, h = 0.78, lang, langColor, color, name, status, statusColor, accent = false }) {
  const mark = langColor || color;
  s.addShape(pres.ShapeType.roundRect, {
    x, y, w, h,
    fill: { color: RAISED },
    line: { color: accent ? ACCENT : SLATE, width: accent ? 1.25 : 0.75 },
    rectRadius: 0.055,
    shadow: NO_SHADOW,
  });
  dot(s, x + 0.15, y + 0.15, mark);
  text(s, lang, x + 0.29, y + 0.105, w - 1.1, 0.2, {
    fontFace: MONO, fontSize: 8, color: FAINT, valign: "middle",
  });
  if (status) {
    text(s, status, x + w - 1.15, y + 0.105, 1.0, 0.2, {
      fontFace: MONO, fontSize: 8, color: statusColor, align: "right", valign: "middle",
    });
  }
  text(s, name, x + 0.15, y + 0.365, w - 0.3, 0.3, {
    fontFace: MONO, fontSize: 10.5, color: accent ? ACCENT_TEXT : BRIGHT, valign: "middle",
  });
}

function codeLine(runs) {
  return runs.map((r, i) =>
    typeof r === "string"
      ? { text: r, options: { color: TEXT } }
      : { text: r.text, options: { ...r.options, breakLine: i < runs.length - 1 } }
  );
}

/* ── masters ────────────────────────────────────────────────────────────── */
pres.defineSlideMaster({ title: "CONTENT", background: { color: GROUND }, objects: [
  { text: { text: "◈  Polymuse", options: {
    x: M, y: 0.3, w: 4, h: 0.28, margin: 0, fontFace: SANS, fontSize: 10.5,
    color: MUTED, charSpacing: 0.4, valign: "middle", shadow: NO_SHADOW } } },
  { text: { text: "Build Without APIs Hackathon", options: {
    x: RIGHT - 4.2, y: 0.3, w: 4.2, h: 0.28, margin: 0, fontFace: SANS, fontSize: 9.5,
    color: FAINT, align: "right", valign: "middle", shadow: NO_SHADOW } } },
  { line: { x: M, y: 0.7, w: CW, h: 0, line: { color: BORDER, width: 0.75 } } },
  { text: { text: "Graftcode × EtriqAi", options: {
    x: M, y: 6.96, w: 4, h: 0.24, margin: 0, fontFace: SANS, fontSize: 9,
    color: FAINT, valign: "middle", shadow: NO_SHADOW } } },
] });

pres.defineSlideMaster({ title: "TITLE", background: { path: "assets/canvas-grid.png" }, objects: [] });

const page = (s, n) => text(s, String(n).padStart(2, "0"), RIGHT - 0.6, 6.96, 0.6, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, align: "right", valign: "middle",
});

const title = (s, copy, opts = {}) => text(s, copy, M, 1.02, 10.6, 0.95, {
  fontSize: 36, color: BRIGHT, lineSpacingMultiple: 0.95, ...opts,
});

const subtitle = (s, copy, x = M, y = 1.98, w = 9.6) => text(s, copy, x, y, w, 0.6, {
  fontSize: 14.5, color: MUTED, lineSpacingMultiple: 1.25,
});

/* ═══ 01 · OPEN ═══════════════════════════════════════════════════════════ */
pres.addSection({ title: "Open" });
let s = pres.addSlide({ masterName: "TITLE", sectionTitle: "Open" });

text(s, "◈", M, 0.72, 0.5, 0.5, {
  fontSize: 22, color: BRIGHT, valign: "middle",
});
text(s, "Polymuse", M + 0.42, 0.78, 3, 0.34, {
  fontSize: 12, color: MUTED, charSpacing: 1.2, valign: "middle",
});

text(s, "Different languages.\nOne canvas.", M, 1.72, 8.1, 2.1, {
  fontSize: 54, color: BRIGHT, lineSpacingMultiple: 0.98,
});
text(s, "A visual IDE where the unit is a function, not an endpoint.", M, 3.92, 7.4, 0.6, {
  fontSize: 18, color: MUTED, lineSpacingMultiple: 1.2,
});

/* the languages Graftcode 1.5 hosts — identity dots, nothing larger */
text(s, "hosted by graftcode", 9.85, 1.86, 2.6, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, charSpacing: 0.6,
});
[
  ["python", PYTHON],
  ["typescript", TYPESCRIPT],
  ["java", JAVA],
  [".net", CSHARP],
  ["php", PHP],
  ["ruby", RUBY],
].forEach(([lang, color], i) => {
  dot(s, 9.86, 2.24 + i * 0.38, color, 0.08);
  text(s, lang, 10.06, 2.15 + i * 0.38, 2.2, 0.26, {
    fontFace: MONO, fontSize: 9.5, color: MUTED, valign: "middle",
  });
});

/* a fragment of the canvas */
[
  { x: M, lang: "python · analytics", color: PYTHON, name: "detect_outliers" },
  { x: M + 4.34, lang: "typescript · transforms", color: TYPESCRIPT, name: "scoreRisk" },
  { x: M + 8.68, lang: "python · report", color: PYTHON, name: "generate_summary" },
].forEach((n) => node(s, { ...n, y: 5.32, w: 2.95, h: 0.82 }));
edge(s, M + 2.95, 5.73, M + 4.3, 5.73);
edge(s, M + 4.34 + 2.95, 5.73, M + 8.64, 5.73);

text(s, "one run · every hop inspectable", M, 6.38, 6, 0.24, {
  fontFace: MONO, fontSize: 9, color: FAINT,
});
text(s, "Built with Graftcode for the Build Without APIs Hackathon", M, 6.96, 8, 0.24, {
  fontSize: 9.5, color: FAINT, valign: "middle",
});
page(s, 1);
s.addNotes("0:00. Hook: Python for data, Java for enterprise, TypeScript for apps. Combining them normally costs endpoints, schemas and clients. Polymuse removes the glue. Built with Graftcode for the Build Without APIs Hackathon.");

/* ═══ 02 · PROBLEM ════════════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Open" });
title(s, "Glue code costs more than the logic");
text(s,
  "A Python model, a Java service and a TypeScript app need a route, a schema and a client between every pair. None of that code is the thing you set out to build.",
  M, 2.5, 5.25, 2.3, { fontSize: 16, color: TEXT, lineSpacingMultiple: 1.3 });

/* the glue, in the chrome of an editor */
const glueX = 6.9, glueY = 2.35, glueW = RIGHT - glueX, glueH = 3.05;
s.addShape(pres.ShapeType.roundRect, {
  x: glueX, y: glueY, w: glueW, h: glueH,
  fill: { color: CHROME }, line: { color: SLATE, width: 0.75 },
  rectRadius: 0.07, shadow: NO_SHADOW,
});
text(s, "the glue between two functions", glueX + 0.24, glueY + 0.14, glueW - 0.48, 0.26, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
});
rule(s, glueX, glueY + 0.46, glueW, BORDER);
text(s, [
  codeLine([
    { text: "router", options: { color: TEXT } },
    { text: ".post(", options: { color: MUTED } },
    { text: "'/score'", options: { color: CODE_STRING } },
    { text: ", async (req, res) => {", options: { color: MUTED } },
  ]),
  codeLine([
    { text: "  const input = ", options: { color: CODE_KEYWORD } },
    { text: "ScoreRequest", options: { color: CODE_IDENT } },
    { text: ".parse(req.body);", options: { color: TEXT } },
  ]),
  codeLine([
    { text: "  const result = ", options: { color: CODE_KEYWORD } },
    { text: "await ", options: { color: CODE_KEYWORD } },
    { text: "python", options: { color: CODE_IDENT } },
    { text: ".score(input);", options: { color: TEXT } },
  ]),
  codeLine([
    { text: "  res.json(result);", options: { color: TEXT } },
  ]),
  codeLine([
    { text: "});", options: { color: MUTED } },
  ]),
  codeLine([
    { text: "// and another client for Java, and another for .NET", options: { color: FAINT, italic: true } },
  ]),
], glueX + 0.24, glueY + 0.66, glueW - 0.48, glueH - 0.8, {
  fontFace: MONO, fontSize: 10.5, color: TEXT, lineSpacingMultiple: 1.7, valign: "top",
});

rule(s, M, 5.95, CW, BORDER);
text(s, [
  { text: "3", options: { fontFace: MONO, fontSize: 15, color: BRIGHT } },
  { text: " runtimes   ·   ", options: { color: MUTED } },
  { text: "3", options: { fontFace: MONO, fontSize: 15, color: BRIGHT } },
  { text: " API layers   ·   ", options: { color: MUTED } },
  { text: "0", options: { fontFace: MONO, fontSize: 15, color: ACCENT_TEXT } },
  { text: " of them are the product", options: { color: TEXT } },
], M, 6.14, CW, 0.48, { fontSize: 13.5, valign: "middle" });
page(s, 2);
s.addNotes("Problem slide. The honest framing: every pair of runtimes adds a route, a schema and a client, and none of it is the function you actually wrote. Swap the 3 / 3 counts for a number from your own project if you have one — do not invent benchmarks.");

/* ═══ 03 · HOW IT WORKS ═══════════════════════════════════════════════════ */
pres.addSection({ title: "Product" });
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Product" });
title(s, "The unit is a function, not an endpoint");
subtitle(s, "You write a plain function. Graftcode hosts it unchanged. Polymuse discovers it as a node.");

const steps = [
  { lang: "python · analytics", color: PYTHON, name: "detect_outliers",
    head: "Write", body: "A plain static method. No decorator, no route, no schema." },
  { lang: "graftcode gateway", color: FAINT, name: "gg · :8101",
    head: "Host", body: "The Gateway serves the module unchanged and exposes it over MCP." },
  { lang: "mcp · /mcp", color: FAINT, name: "tools/list",
    head: "Discover", body: "Every exposed method becomes a typed node. Nothing is hand-registered." },
  { lang: "typescript · transforms", color: TYPESCRIPT, name: "scoreRisk",
    head: "Wire", body: "Drag nodes and connect typed ports. Nested fields can be picked per edge." },
  { lang: "engine · kahn dag", color: MUTED, name: "Ctrl+Enter", accent: true,
    head: "Run", body: "Inputs resolve connected > literal > default. The trace shows every hop." },
];
const nodeW = 2.06, nodeGap = 0.33;
steps.forEach((step, i) => {
  const x = M + i * (nodeW + nodeGap);
  if (i < steps.length - 1) edge(s, x + nodeW, 3.36, x + nodeW + nodeGap - 0.03, 3.36);
  node(s, { x, y: 2.95, w: nodeW, h: 0.8, ...step });
  text(s, step.head, x, 3.98, nodeW, 0.36, { fontSize: 17, color: BRIGHT });
  text(s, step.body, x, 4.38, nodeW - 0.08, 1.0, {
    fontSize: 11.5, color: MUTED, lineSpacingMultiple: 1.25,
  });
});

rule(s, M, 5.72, CW, BORDER);
text(s, "No routes. No schemas. No clients.", M, 5.95, 7.5, 0.5, {
  fontSize: 22, color: BRIGHT,
});
text(s, "tools/list → typed nodes", RIGHT - 3.5, 6.05, 3.5, 0.3, {
  fontFace: MONO, fontSize: 9.5, color: FAINT, align: "right",
});
page(s, 3);
s.addNotes("0:20 to 1:00. Show analytics.py and transformations.ts: plain static methods. Then show the Connections panel — three green services — and the function library. Every node there was generated by tools/list; none was hand-registered.");

/* ═══ 04 · CAPABILITIES ═══════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Product" });
title(s, "What you can do on the canvas");

const capabilities = [
  ["Discover", "Refresh a Gateway and every exposed method becomes a typed node. Nothing is hand-registered.", "tools/list"],
  ["Compose", "Typed ports reject string → number[]. Cycles and double-wired inputs are refused.", "typecheck"],
  ["Execute", "Kahn-scheduled. Failures block only their downstream; independent branches keep running.", "partial"],
  ["Inspect", "Inputs, outputs, timings, retries and the raw MCP response for every node.", "run trace"],
  ["Mix transports", "One graph calls Python over MCP, TypeScript over MCP and a generated Graft.", "mcp · graft"],
  ["Keep it", "Local-first workspaces, autosave, JSON import/export, undo, command palette.", "local-first"],
];
capabilities.forEach(([head, body, tag], i) => {
  const col = i % 2, row = Math.floor(i / 2);
  const x = M + col * 6.06;
  const y = 2.02 + row * 1.4;
  rule(s, x, y, 5.42, BORDER);
  text(s, head, x, y + 0.16, 4.2, 0.4, { fontSize: 16.5, color: BRIGHT });
  text(s, tag, x + 3.9, y + 0.22, 1.52, 0.26, {
    fontFace: MONO, fontSize: 8.5, color: FAINT, align: "right",
  });
  text(s, body, x, y + 0.6, 5.15, 0.68, {
    fontSize: 11.5, color: MUTED, lineSpacingMultiple: 1.3,
  });
});
page(s, 4);
s.addNotes("1:00 to 2:00. Walk the function library, then the graph, then press Ctrl+Enter. Emphasise that connections are type-checked and that a partial run never renders as success.");

/* ═══ 05 · DEMO ═══════════════════════════════════════════════════════════ */
pres.addSection({ title: "Proof" });
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proof" });
title(s, "Demo: payment risk across two languages");
text(s, "transaction-analysis  ·  python + typescript  ·  1 graft", M, 1.92, 8, 0.24, {
  fontFace: MONO, fontSize: 9, color: FAINT,
});

const shotX = M, shotY = 2.22, shotW = 7.95, shotH = shotW / (1680 / 980);
s.addImage({ path: "../demo.png", x: shotX, y: shotY, w: shotW, h: shotH });
s.addShape(pres.ShapeType.rect, {
  x: shotX, y: shotY, w: shotW, h: shotH,
  line: { color: SLATE, width: 0.75 },
  shadow: NO_SHADOW,
});

[
  { tag: "python · statistics", color: PYTHON, head: "detect_outliers", body: "15,000 lands outside the band and is flagged." },
  { tag: "typescript · risk", color: TYPESCRIPT, head: "scoreRisk → classifyRisk", body: "The flagged transaction scores HIGH." },
  { tag: "live discovery", color: ACCENT_TEXT, head: "calculate_median", body: "Add it, refresh, it becomes a node. No edit to Polymuse." },
].forEach((item, i) => {
  const x = 9.22, y = 2.18 + i * 1.46;
  rule(s, x, y, 3.26, BORDER);
  dot(s, x, y + 0.25, item.color, 0.075);
  text(s, item.tag, x + 0.18, y + 0.16, 3.05, 0.24, {
    fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
  });
  text(s, item.head, x, y + 0.48, 3.26, 0.3, {
    fontFace: MONO, fontSize: 11, color: BRIGHT, valign: "middle",
  });
  text(s, item.body, x, y + 0.82, 3.15, 0.55, {
    fontSize: 10.5, color: MUTED, lineSpacingMultiple: 1.25,
  });
});
page(s, 5);
s.addNotes("2:00 to 2:40. Run, click Detect Outliers, show the chart. Then the live discovery step from docs/DEMO.md: add calculate_median, restart the Python Gateway, refresh, wire it, run. The median replaces the outlier-skewed mean and nothing in Polymuse was edited.");

/* ═══ 06 · FAILURES ═══════════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proof" });
title(s, "Failures are honest");
subtitle(s, "A stopped Gateway never renders as a false success.");

node(s, { x: M + 0.25, y: 2.75, w: 2.55, lang: "python · analytics", langColor: PYTHON,
  name: "detect_outliers", status: "failed", statusColor: ERROR });
node(s, { x: M + 3.35, y: 2.75, w: 2.55, lang: "typescript · transforms", langColor: TYPESCRIPT,
  name: "scoreRisk", status: "blocked", statusColor: WARN });
edge(s, M + 0.25 + 2.55, 3.14, M + 3.3, 3.14);
node(s, { x: M + 0.25, y: 4.35, w: 2.55, lang: "typescript · transforms", langColor: TYPESCRIPT,
  name: "transaction_count", status: "succeeded", statusColor: SUCCESS });

text(s, "independent branch", M + 3.35, 4.55, 2.5, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
});
text(s, "run · partial  ·  2 of 3 nodes completed", M + 0.25, 5.55, 5.9, 0.28, {
  fontFace: MONO, fontSize: 9.5, color: WARN,
});

text(s,
  "Stop the Python Gateway mid-run. Its nodes fail with SERVICE_UNAVAILABLE within seconds, and everything downstream is blocked — not silently skipped.",
  7.15, 2.55, 5.35, 1.3, { fontSize: 14.5, color: TEXT, lineSpacingMultiple: 1.3 });
text(s,
  "The independent count branch still completes. Restart the Gateway and it reconnects and re-discovers on its own.",
  7.15, 4.15, 5.35, 1.2, { fontSize: 14.5, color: TEXT, lineSpacingMultiple: 1.3 });
text(s, "SERVICE_UNAVAILABLE", 7.15, 5.85, 4, 0.26, {
  fontFace: MONO, fontSize: 10, color: ERROR,
});
page(s, 6);
s.addNotes("Optional if time allows. Failure demo from docs/DEMO.md: stop the Python Gateway, run, show the failed and blocked nodes and the independent branch still succeeding. The run ends partial — never a false success. Restart and it reconnects by itself.");

/* ═══ 07 · MUSE / BACK END ════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proof" });
title(s, "Workflows become the back end of real apps", { w: 9.4 });
text(s,
  "Ask Muse for “a web app that scores payments with my transaction-analysis workflow”. It writes the app around the workflow you already built.",
  M, 2.45, 5.9, 1.7, { fontSize: 16, color: TEXT, lineSpacingMultiple: 1.3 });
text(s, [
  { text: "The app calls the workflow through ", options: { color: MUTED } },
  { text: "/api/workflows", options: { fontFace: MONO, color: ACCENT_TEXT, fontSize: 12 } },
  { text: ", and every call shows up in the run trace.", options: { color: MUTED } },
], M, 4.35, 5.7, 1.1, { fontSize: 12.5, lineSpacingMultiple: 1.35 });

const codeX = 7.15, codeY = 2.1, codeW = RIGHT - codeX, codeH = 4.15;
s.addShape(pres.ShapeType.roundRect, {
  x: codeX, y: codeY, w: codeW, h: codeH,
  fill: { color: CHROME }, line: { color: SLATE, width: 0.75 },
  rectRadius: 0.07, shadow: NO_SHADOW,
});
text(s, "risk-api / server.ts", codeX + 0.22, codeY + 0.14, codeW - 0.44, 0.26, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
});
rule(s, codeX, codeY + 0.46, codeW, BORDER);
text(s, [
  codeLine([
    { text: "const ", options: { color: CODE_KEYWORD } },
    { text: "run = ", options: { color: TEXT } },
    { text: "await ", options: { color: CODE_KEYWORD } },
    { text: "runWorkflow(", options: { color: CODE_IDENT } },
  ]),
  codeLine([
    { text: "  'transaction-analysis',", options: { color: CODE_STRING } },
  ]),
  codeLine([
    { text: "  { values }", options: { color: TEXT } },
  ]),
  codeLine([
    { text: ");", options: { color: MUTED } },
  ]),
  codeLine([
    { text: "res.json({ risk: run.outputs.risk_out });", options: { color: TEXT } },
  ]),
], codeX + 0.22, codeY + 0.7, codeW - 0.44, 2.0, {
  fontFace: MONO, fontSize: 10.5, color: TEXT, lineSpacingMultiple: 1.75,
});
text(s, "verified end to end  ·  Score → LOW  ·  the run appears in the trace", codeX + 0.22, codeY + codeH - 0.52, codeW - 0.44, 0.3, {
  fontFace: MONO, fontSize: 8.5, color: FAINT,
});
page(s, 7);
s.addNotes("Verified end to end with a scripted model: Score returns Risk level LOW and the run appears in the trace. This is the zero-glue payoff: the workflow is the back end, and the app is generated around it.");

/* ═══ 08 · CLOSE ══════════════════════════════════════════════════════════ */
pres.addSection({ title: "Close" });
s = pres.addSlide({ masterName: "TITLE", sectionTitle: "Close" });
text(s, "◈", M, 0.72, 0.5, 0.5, { fontSize: 22, color: BRIGHT, valign: "middle" });
text(s, "Polymuse", M + 0.42, 0.78, 3, 0.34, {
  fontSize: 12, color: MUTED, charSpacing: 1.2, valign: "middle",
});

text(s, "Write the function.\nSkip the glue.", M, 1.72, 10.5, 2.2, {
  fontSize: 54, color: BRIGHT, lineSpacingMultiple: 0.98,
});
text(s, "Different languages. One canvas.", M, 4.05, 8, 0.5, {
  fontSize: 19, color: MUTED,
});

text(s, "polymuse.toeesh.gay", M, 5.12, 4, 0.3, {
  fontFace: MONO, fontSize: 11.5, color: BRIGHT, underline: { color: FAINT },
});
text(s, "github.com/toeeshchaudhary", M + 4.2, 5.12, 5, 0.3, {
  fontFace: MONO, fontSize: 11.5, color: BRIGHT, underline: { color: FAINT },
});

rule(s, M, 5.95, CW, BORDER);
text(s, "Built with Graftcode for the Build Without APIs Hackathon", M, 6.14, 8, 0.28, {
  fontSize: 10, color: FAINT, valign: "middle",
});
text(s, "Without Graftcode we would be building the runtime bridge, not the product.", M, 6.52, 9.5, 0.28, {
  fontSize: 10, color: FAINT, italic: true, valign: "middle",
});
page(s, 8);
s.addNotes("2:40. Close on the line: without Graftcode we would be building the runtime bridge, not the product. Check the links before presenting.");

/* ── write ──────────────────────────────────────────────────────────────── */
pres.writeFile({ fileName: "Polymuse-pitch.pptx" }).then(() => {
  console.log("wrote Polymuse-pitch.pptx");
});
