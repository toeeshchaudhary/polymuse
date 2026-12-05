/*
 * Polymuse hackathon pitch deck.
 *
 * Built from the project's own design system (DESIGN.md): neutral two-layer
 * dark chrome, one rationed blue, semantic status colours, language identity
 * dots no larger than 8px, Segoe UI for prose and a mono face for anything the
 * machine owns. No shadows, no gradients, no glow.
 *
 *   cd docs/pitch && bun install          # once
 *   cd docs/pitch && bun run build        # writes Polymuse-pitch.pptx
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
  text(s, lang, x + 0.29, y + 0.105, status ? w - 1.37 : w - 0.44, 0.2, {
    fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
  });
  if (status) {
    text(s, status, x + w - 1.12, y + 0.105, 0.97, 0.2, {
      fontFace: MONO, fontSize: 8.5, color: statusColor, align: "right", valign: "middle",
    });
  }
  text(s, name, x + 0.15, y + 0.365, w - 0.3, 0.3, {
    fontFace: MONO, fontSize: 10.5, color: accent ? ACCENT_TEXT : BRIGHT, valign: "middle",
  });
}

function codeBlock(lines) {
  return lines.flatMap((runs, line) =>
    runs.map((r, i) => ({
      text: r.text,
      options: {
        ...r.options,
        breakLine: i === runs.length - 1 && line < lines.length - 1,
      },
    }))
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
    x: M, y: 6.96, w: 4, h: 0.24, margin: 0, fontFace: SANS, fontSize: 9.5,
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

text(s, "◈", M, 0.72, 0.4, 0.5, { fontSize: 22, color: BRIGHT, valign: "middle" });
text(s, "Polymuse", M + 0.42, 0.78, 3, 0.34, {
  fontSize: 11.5, color: MUTED, charSpacing: 1.2, valign: "middle",
});

text(s, "Different languages.\nOne canvas.", M, 1.72, 8.9, 2.1, {
  fontSize: 54, color: BRIGHT, lineSpacingMultiple: 0.98,
});
text(s, "A visual IDE where the unit is a function, not an endpoint.", M, 3.92, 8.9, 0.6, {
  fontSize: 16.5, color: MUTED, lineSpacingMultiple: 1.2,
});

/* the languages Graftcode 1.5 hosts — identity dots, nothing larger */
text(s, "Hosted by Graftcode", 9.85, 1.86, 2.6, 0.24, {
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
  fontFace: MONO, fontSize: 9.5, color: FAINT,
});
text(s, "Built with Graftcode for the Build Without APIs Hackathon", M, 6.96, 8, 0.24, {
  fontSize: 9.5, color: FAINT, valign: "middle",
});
page(s, 1);
s.addNotes(`0:00 — OPEN (8 seconds)

Say: "Python for the model. TypeScript for the product. Java for the billing. Every team I meet has this shape, and every team pays for the glue between them. Polymuse deletes that glue."

Then: "In the next three minutes: the problem, who it is for, the product, a live demo, and what we proved."

Do not explain MCP yet. Let them see the canvas fragment first.`);

/* ═══ 02 · PROBLEM ════════════════════════════════════════════════════════ */
pres.addSection({ title: "Problem" });
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Problem" });
title(s, "Every function has a second job: wiring", { w: 11.6, fontSize: 34 });
text(s,
  "You write detect_outliers in Python. The product is TypeScript. The report is Java. To call it you need a route, a schema, a client, auth, retries and a place to watch it fail. None of that is the function you set out to write.",
  M, 2.48, 5.25, 2.6, { fontSize: 16.5, color: TEXT, lineSpacingMultiple: 1.3 });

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
text(s, codeBlock([
  [
    { text: "router", options: { color: TEXT } },
    { text: ".post(", options: { color: MUTED } },
    { text: "'/score'", options: { color: CODE_STRING } },
    { text: ", async (req, res) => {", options: { color: MUTED } },
  ],
  [
    { text: "  const input = ", options: { color: CODE_KEYWORD } },
    { text: "ScoreRequest", options: { color: CODE_IDENT } },
    { text: ".parse(req.body);", options: { color: TEXT } },
  ],
  [
    { text: "  const result = ", options: { color: CODE_KEYWORD } },
    { text: "await ", options: { color: CODE_KEYWORD } },
    { text: "python", options: { color: CODE_IDENT } },
    { text: ".score(input);", options: { color: TEXT } },
  ],
  [
    { text: "  res.json(result);", options: { color: TEXT } },
  ],
  [
    { text: "});", options: { color: MUTED } },
  ],
  [
    { text: "// and another client for Java, and another for .NET", options: { color: FAINT, italic: true } },
  ],
]), glueX + 0.24, glueY + 0.66, glueW - 0.48, glueH - 0.8, {
  fontFace: MONO, fontSize: 10.5, color: TEXT, lineSpacingMultiple: 1.7, valign: "top",
});

rule(s, M, 5.95, CW, BORDER);
text(s, [
  { text: "3", options: { fontFace: MONO, fontSize: 16.5, color: BRIGHT } },
  { text: " languages   ·   ", options: { color: MUTED } },
  { text: "6", options: { fontFace: MONO, fontSize: 16.5, color: BRIGHT } },
  { text: " one-way bridges   ·   ", options: { color: MUTED } },
  { text: "0", options: { fontFace: MONO, fontSize: 16.5, color: ACCENT_TEXT } },
  { text: " lines of product logic", options: { color: TEXT } },
], M, 6.14, CW, 0.48, { fontSize: 13.5, valign: "middle" });
page(s, 2);
s.addNotes(`0:08 — PROBLEM (22 seconds)

Say: "Here is the thing we keep doing. The function is four lines. Around it we write a route, a request schema, a response schema, a typed client, error mapping, retries. Then we do it again for the next language, and the next."

Point at the code block: "This is real glue. It is not the product, but it is what the team maintains."

Land the line: "Three languages, six one-way bridges, and zero lines of that are the thing we set out to build."

Do not read the code aloud. Let them scan it.

Transition: "So the question is: who feels this most?"`);

/* ═══ 03 · WHO ════════════════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Problem" });
title(s, "Built for the people who own the glue", { w: 11.6, fontSize: 34 });
subtitle(s, "Two roles, one canvas: the person who writes the function and the person who runs it.", M, 1.95, 10.8);

function persona(s, { x, y, w, h, tag, head, body, foot, color }) {
  s.addShape(pres.ShapeType.roundRect, {
    x, y, w, h,
    fill: { color: CHROME }, line: { color: SLATE, width: 0.75 },
    rectRadius: 0.06, shadow: NO_SHADOW,
  });
  dot(s, x + 0.3, y + 0.32, color, 0.08);
  text(s, tag, x + 0.46, y + 0.22, w - 0.76, 0.24, {
    fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
  });
  text(s, head, x + 0.3, y + 0.6, w - 0.6, 0.42, { fontSize: 22, color: BRIGHT });
  text(s, body, x + 0.3, y + 1.14, w - 0.6, 1.0, {
    fontSize: 13.5, color: MUTED, lineSpacingMultiple: 1.3,
  });
  text(s, foot, x + 0.3, y + h - 0.4, w - 0.6, 0.22, {
    fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
  });
}

persona(s, {
  x: M, y: 2.55, w: 5.6, h: 2.55,
  tag: "primary user · writes code",
  head: "The developer",
  body: "Owns functions across Python, TypeScript, Java or .NET. Ships the function, not the API around it. Keyboard-first.",
  foot: "daily driver",
  color: PYTHON,
});
persona(s, {
  x: 6.88, y: 2.55, w: 5.6, h: 2.55,
  tag: "second seat · runs the work",
  head: "The technical analyst",
  body: "Knows the questions, not the runtimes. Wires functions into a workflow, runs it, reads the trace. No SDK.",
  foot: "same canvas",
  color: TYPESCRIPT,
});

rule(s, M, 5.5, CW, BORDER);
text(s, [
  { text: "Not for teams shopping for pre-built SaaS connectors.  ", options: { color: MUTED } },
  { text: "Polymuse composes the code you already own.", options: { color: BRIGHT } },
], M, 5.67, CW, 0.32, { fontSize: 13.5 });
text(s, "starts with one developer  ·  spreads to the team that owns the integration backlog", M, 6.15, CW, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT,
});
page(s, 3);
s.addNotes(`0:30 — WHO IT IS FOR (18 seconds)

Say: "Two people. The developer who owns the function, and the analyst who needs the answer.

The developer lives here all day. They want to write the function and see it become a node, not fill in an API form. The analyst does not care about runtimes. They wire the nodes, press run, and read the trace.

The first one installs it. The second one makes it a team tool."

If asked "who pays?": "Start bottom-up with the developer. The team lead with the integration backlog is the buyer."

Do not list the languages again. The title slide did that.`);

/* ═══ 04 · WHY NOW ════════════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Problem" });
title(s, "The pieces finally exist");
subtitle(s, "The polyglot problem is old. Solving it without hand-written APIs is new.", M, 1.95, 10.8);

[
  {
    num: "01",
    head: "Polyglot is the default",
    body: "A model in Python, a product in TypeScript, billing in Java. Every pair needs a bridge.",
  },
  {
    num: "02",
    head: "MCP is the contract",
    body: "Tools are discovered at runtime. No schema to write, no client to generate, no version drift.",
  },
  {
    num: "03",
    head: "Graftcode hosts it",
    body: "One Gateway per module. Six runtimes. Your code runs unchanged.",
  },
].forEach((item, i) => {
  const x = M + i * 4.04;
  rule(s, x, 2.48, 3.55, BORDER);
  text(s, item.num, x, 2.6, 1, 0.24, { fontFace: MONO, fontSize: 10.5, color: FAINT });
  text(s, item.head, x, 2.9, 3.45, 0.42, { fontSize: 16.5, color: BRIGHT });
  text(s, item.body, x, 3.38, 3.45, 1.0, {
    fontSize: 11.5, color: MUTED, lineSpacingMultiple: 1.3,
  });
});

rule(s, M, 4.78, CW, BORDER);
text(s, "what was missing", M, 4.94, 4, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, charSpacing: 0.6,
});

[
  ["REST / OpenAPI", "You design the API before you can call the function.", FAINT],
  ["n8n / Node-RED", "You compose pre-built blocks, or code in one runtime.", FAINT],
  ["Polymuse", "You compose your own functions, unchanged, across runtimes.", ACCENT_TEXT],
].forEach(([label, body, color], i) => {
  const y = 5.32 + i * 0.46;
  text(s, label, M, y, 2.35, 0.28, {
    fontFace: MONO, fontSize: 9.5, color,
  });
  text(s, body, M + 2.55, y - 0.01, 8.9, 0.28, { fontSize: 11.5, color: TEXT });
});

page(s, 4);
s.addNotes(`0:48 — WHY NOW (14 seconds)

Say: "This problem is not new. What is new is that the pieces exist.

One: polyglot is normal. Two: MCP gives us a runtime contract, so we do not hand-write schemas. Three: Graftcode hosts the function itself, in six runtimes, unchanged.

REST makes you design the API first. Workflow tools make you compose their blocks. We compose your functions."

This is the slide that separates us from n8n and from an API gateway. Say the comparison out loud, do not make the audience read all three rows.

Transition: "Here is what that looks like in the product."`);

/* ═══ 05 · HOW IT WORKS ═══════════════════════════════════════════════════ */
pres.addSection({ title: "Product" });
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Product" });
title(s, "Write the function. We do the rest.");
subtitle(s, "No route, no schema, no client — the Gateway and Polymuse handle the space between.", M, 1.95, 10.9);

const steps = [
  { lang: "python", color: PYTHON, name: "detect_outliers",
    head: "Write", body: "A plain static method. No decorator, no route, no schema." },
  { lang: "gateway", color: FAINT, name: "gg · :8101",
    head: "Host", body: "Graftcode serves the module unchanged and exposes it over MCP." },
  { lang: "mcp", color: FAINT, name: "tools/list",
    head: "Discover", body: "Every exposed method becomes a typed node. Nothing is hand-registered." },
  { lang: "typescript", color: TYPESCRIPT, name: "scoreRisk",
    head: "Wire", body: "Connect typed ports. Nested fields can be picked per edge." },
  { lang: "engine", color: MUTED, name: "Ctrl+Enter", accent: true,
    head: "Run", body: "Inputs resolve connected → literal → default. The trace shows every hop." },
];
const nodeW = 2.06, nodeGap = 0.33;
steps.forEach((step, i) => {
  const x = M + i * (nodeW + nodeGap);
  if (i < steps.length - 1) edge(s, x + nodeW, 3.36, x + nodeW + nodeGap - 0.03, 3.36);
  node(s, { x, y: 2.95, w: nodeW, h: 0.8, ...step });
  text(s, step.head, x, 3.98, nodeW, 0.36, { fontSize: 16.5, color: BRIGHT });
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
page(s, 5);
s.addNotes(`1:02 — HOW IT WORKS (20 seconds)

Say: "You write a normal static method. Save it. The Gateway hosts it. Polymuse calls tools/list, discovers it, and it is a typed node. Drag it next to the others, connect the ports, press Ctrl+Enter.

No route. No schema. No client. The function is the unit."

Point at the five nodes in order. Do not explain Kahn or the DAG here — the trace slide covers execution.

Transition: "That is the loop. Here is what it gives you on top."`);

/* ═══ 06 · CAPABILITIES ═══════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Product" });
title(s, "What the canvas gives you");

const capabilities = [
  ["Live discovery", "Save a function; refresh; it becomes a node. No registration step.", "tools/list"],
  ["Typed composition", "Ports reject string → number[]. Cycles and double-wired inputs are refused.", "typecheck"],
  ["Isolated execution", "A failure blocks only what depends on it. Independent branches finish.", "partial"],
  ["Full trace", "Inputs, outputs, timings, retries and the raw MCP response, per node.", "run trace"],
  ["Mixed transports", "MCP and generated Grafts in one graph, same inspector.", "mcp · graft"],
  ["Local-first", "Autosave, undo, JSON import/export, command palette. Works offline.", "local-first"],
];
capabilities.forEach(([head, body, tag], i) => {
  const col = i % 2, row = Math.floor(i / 2);
  const x = M + col * 6.06;
  const y = 2.02 + row * 1.4;
  rule(s, x, y, 5.42, BORDER);
  text(s, head, x, y + 0.16, 3.68, 0.4, { fontSize: 16.5, color: BRIGHT });
  text(s, tag, x + 3.9, y + 0.22, 1.52, 0.26, {
    fontFace: MONO, fontSize: 8.5, color: FAINT, align: "right",
  });
  text(s, body, x, y + 0.6, 5.15, 0.68, {
    fontSize: 11.5, color: MUTED, lineSpacingMultiple: 1.3,
  });
});
page(s, 6);
s.addNotes(`1:22 — WHAT YOU GET (15 seconds, optional)

Say: "Discovery is live: save, refresh, node. Composition is typed: a string cannot land in number[] by accident. Execution is isolated: one branch can fail and the other keeps going. Every node keeps its inputs, outputs, timing and raw response. And you can mix MCP with a generated Graft in the same graph.

This is local-first. Install it, open a folder, work offline. Your workflows are JSON you can commit."

Do not walk all six like a checklist. Pick discovery, typing and trace. The rest is on the slide.

Transition: "Enough words. Here is a real run."`);

/* ═══ 07 · DEMO ═══════════════════════════════════════════════════════════ */
pres.addSection({ title: "Proof" });
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proof" });
title(s, "Demo: payment risk across two languages", { w: 11.5, fontSize: 34 });
text(s, "transaction-analysis  ·  python + typescript  ·  1 Graft", M, 1.99, 8, 0.22, {
  fontFace: MONO, fontSize: 9.5, color: FAINT,
});

const shotX = M, shotY = 2.22, shotW = 7.95, shotH = shotW / (1680 / 980);
s.addImage({ path: "../demo.png", x: shotX, y: shotY, w: shotW, h: shotH });
s.addShape(pres.ShapeType.rect, {
  x: shotX, y: shotY, w: shotW, h: shotH,
  line: { color: SLATE, width: 0.75 },
  shadow: NO_SHADOW,
});

[
  { tag: "python · statistics", color: PYTHON, head: "detect_outliers", body: "Flags the 15,000 outlier before scoring." },
  { tag: "typescript · risk", color: TYPESCRIPT, head: "scoreRisk → classifyRisk", body: "Scores the same transaction HIGH." },
  { tag: "live discovery", color: ACCENT_TEXT, head: "calculate_median", body: "Add it, refresh, it becomes a node. Polymuse is untouched." },
].forEach((item, i) => {
  const x = 9.22, y = 2.18 + i * 1.46;
  rule(s, x, y, 3.26, BORDER);
  dot(s, x, y + 0.25, item.color, 0.075);
  text(s, item.tag, x + 0.18, y + 0.16, 3.05, 0.24, {
    fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
  });
  text(s, item.head, x, y + 0.48, 3.26, 0.3, {
    fontFace: MONO, fontSize: 10.5, color: BRIGHT, valign: "middle",
  });
  text(s, item.body, x, y + 0.82, 3.15, 0.55, {
    fontSize: 10.5, color: MUTED, lineSpacingMultiple: 1.25,
  });
});
page(s, 7);
s.addNotes(`1:37 — DEMO (40 seconds)

Choreography:
1. The project is open on transaction-analysis. The two Gateways are green in Services.
2. Point at the graph: "Python on the left, TypeScript on the right, one canvas."
3. Press Ctrl+Enter. Wait for the run to finish. Point at the status bar: "Run succeeded."
4. Click Detect Outliers. The inspector shows the resolved inputs, threshold 2, and output [15,000].
5. Say: "The outlier is found before anything is scored. That is the Python function."
6. Click Calculate Risk Score. "The same transaction now scores HIGH in TypeScript. No client, no API call in the code."
7. Live discovery: open analytics.py, add calculate_median, save. Restart the Python Gateway, refresh Services. Drag the new node, wire it, run. "Nothing in Polymuse was edited. It discovered the function."

If a Gateway is slow, narrate the wait: "tools/list is running; this is the MCP round trip." Do not fill silence with apologies.

Fallback: if the live edit fails, use the screenshot and the trace. The screenshot is the same graph.`);

/* ═══ 08 · FAILURES ═══════════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proof" });
title(s, "A partial run never looks like a success", { w: 11.6, fontSize: 34 });
subtitle(s, "Stop a Gateway mid-run and the UI tells the truth.", M, 1.95, 9.6);

node(s, { x: M + 0.25, y: 2.75, w: 2.55, lang: "python", langColor: PYTHON,
  name: "detect_outliers", status: "failed", statusColor: ERROR });
node(s, { x: M + 3.35, y: 2.75, w: 2.55, lang: "typescript", langColor: TYPESCRIPT,
  name: "scoreRisk", status: "blocked", statusColor: WARN });
edge(s, M + 0.25 + 2.55, 3.14, M + 3.3, 3.14);
node(s, { x: M + 0.25, y: 4.35, w: 2.55, lang: "typescript", langColor: TYPESCRIPT,
  name: "transaction_count", status: "succeeded", statusColor: SUCCESS });

text(s, "independent branch", M + 0.25, 5.2, 2.5, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, valign: "middle",
});
text(s, "run · partial  ·  branch isolated", M + 0.25, 5.55, 5.9, 0.28, {
  fontFace: MONO, fontSize: 9.5, color: WARN,
});

text(s,
  "Stop the Python Gateway mid-run. Its nodes fail with SERVICE_UNAVAILABLE within seconds, and everything downstream is blocked — not silently skipped.",
  7.15, 2.64, 5.35, 1.3, { fontSize: 14.5, color: TEXT, lineSpacingMultiple: 1.3 });
text(s,
  "The independent count branch still completes. Restart the Gateway and it reconnects and re-discovers on its own.",
  7.15, 4.15, 5.35, 1.2, { fontSize: 14.5, color: TEXT, lineSpacingMultiple: 1.3 });
text(s, "SERVICE_UNAVAILABLE", 7.15, 5.85, 4, 0.26, {
  fontFace: MONO, fontSize: 10.5, color: ERROR,
});
page(s, 8);
s.addNotes(`2:17 — HONEST FAILURES (15 seconds, optional)

Say: "Most demos only show the happy path. Stop the Python Gateway mid-run and this is what you get: failed, blocked, and one independent branch that still finishes. The run ends partial. It never renders as success. Restart the Gateway and it reconnects by itself."

This slide buys credibility. If you have 3 minutes total, show it for five seconds and move on.`);

/* ═══ 09 · BACK END ═══════════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proof" });
title(s, "The workflow becomes the backend", { w: 11.2, fontSize: 34 });
text(s,
  "Ask Muse for a web app that uses transaction-analysis. It writes the app around the workflow you already built.",
  M, 2.35, 5.9, 1.5, { fontSize: 16.5, color: TEXT, lineSpacingMultiple: 1.3 });
text(s, [
  { text: "Every call goes through ", options: { color: MUTED } },
  { text: "/api/workflows", options: { fontFace: MONO, color: ACCENT_TEXT, fontSize: 11.5 } },
  { text: " and lands in the same run trace.", options: { color: MUTED } },
], M, 4.05, 5.7, 1.0, { fontSize: 13.5, lineSpacingMultiple: 1.35 });
text(s, "One workflow. A UI, a script and an agent all call it.", M, 5.05, 5.7, 0.5, {
  fontSize: 14.5, color: BRIGHT,
});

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
text(s, codeBlock([
  [
    { text: "const ", options: { color: CODE_KEYWORD } },
    { text: "run = ", options: { color: TEXT } },
    { text: "await ", options: { color: CODE_KEYWORD } },
    { text: "runWorkflow(", options: { color: CODE_IDENT } },
  ],
  [
    { text: "  'transaction-analysis',", options: { color: CODE_STRING } },
  ],
  [
    { text: "  { values }", options: { color: TEXT } },
  ],
  [
    { text: ");", options: { color: MUTED } },
  ],
  [
    { text: "res.json({ risk: run.outputs.risk_out });", options: { color: TEXT } },
  ],
]), codeX + 0.22, codeY + 0.7, codeW - 0.44, 2.0, {
  fontFace: MONO, fontSize: 10.5, color: TEXT, lineSpacingMultiple: 1.75,
});
text(s, "verified end to end  ·  Score → LOW  ·  the run appears in the trace", codeX + 0.22, codeY + codeH - 0.52, codeW - 0.44, 0.3, {
  fontFace: MONO, fontSize: 8.5, color: FAINT,
});
page(s, 9);
s.addNotes(`2:32 — WORKFLOW AS BACKEND (18 seconds)

Say: "The canvas is not the end. The workflow is a backend. Ask Muse for an app, and it writes the UI around the workflow. The app calls runWorkflow, and every call shows up in the same trace.

One workflow, three clients: a UI, a script, an agent. No extra API to maintain."

Verified end to end: Score returns LOW. Do not claim a marketplace yet.`);

/* ═══ 10 · PROOF & NEXT ═══════════════════════════════════════════════════ */
s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proof" });
title(s, "What we've proven — and what's next", { w: 11.6, fontSize: 34 });

text(s, "proven", M, 1.98, 2, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, charSpacing: 0.6,
});
[
  ["6", "runtimes hosted by Graftcode Gateway 1.5.2"],
  ["1", "cross-language workflow, end to end"],
  ["0", "mocked nodes in the workflow"],
].forEach(([num, body], i) => {
  const y = 2.42 + i * 0.9;
  text(s, num, M, y, 0.9, 0.55, { fontFace: MONO, fontSize: 34, color: BRIGHT });
  text(s, body, M + 1.05, y + 0.08, 4.35, 0.6, {
    fontSize: 13.5, color: MUTED, lineSpacingMultiple: 1.25,
  });
});
text(s, "Real Gateway. Real dataset. Real failures.", M, 5.25, 5.2, 0.26, {
  fontFace: MONO, fontSize: 9.5, color: FAINT,
});

text(s, "next", 6.72, 1.98, 2, 0.24, {
  fontFace: MONO, fontSize: 8.5, color: FAINT, charSpacing: 0.6,
});
[
  ["Apps from workflows", "Muse writes the UI; the workflow is the backend."],
  ["Team workspaces", "Share a workflow, not a screenshot."],
  ["A Graft library", "Reusable functions across projects."],
].forEach(([head, body], i) => {
  const y = 2.42 + i * 0.9;
  rule(s, 6.72, y - 0.1, 5.76, BORDER);
  text(s, head, 6.72, y, 5.6, 0.36, { fontSize: 16.5, color: BRIGHT });
  text(s, body, 6.72, y + 0.38, 5.6, 0.4, { fontSize: 11.5, color: MUTED });
});

rule(s, M, 5.85, CW, BORDER);
text(s, "Bottom-up: one developer installs it → the team shares a workflow → the workflow becomes the team's backend.", M, 6.02, CW, 0.26, {
  fontFace: MONO, fontSize: 9.5, color: FAINT,
});
page(s, 10);
s.addNotes(`2:50 — PROOF AND NEXT (18 seconds)

Say: "Six runtimes through a real Gateway. One cross-language workflow, end to end. Zero mocked nodes in the workflow. And when it fails, it fails honestly.

Next: apps generated around workflows, team workspaces, and a library of reusable Grafts. It spreads bottom-up: one developer, one shared workflow, one team backend."

Do not invent users, revenue or benchmarks. The honest numbers are the six runtimes and the zero mocked nodes.

Transition: "One line to close."`);

/* ═══ 11 · CLOSE ══════════════════════════════════════════════════════════ */
pres.addSection({ title: "Close" });
s = pres.addSlide({ masterName: "TITLE", sectionTitle: "Close" });
text(s, "◈", M, 0.72, 0.4, 0.5, { fontSize: 22, color: BRIGHT, valign: "middle" });
text(s, "Polymuse", M + 0.42, 0.78, 3, 0.34, {
  fontSize: 11.5, color: MUTED, charSpacing: 1.2, valign: "middle",
});

text(s, "Write the function.\nSkip the glue.", M, 1.72, 10.5, 2.2, {
  fontSize: 54, color: BRIGHT, lineSpacingMultiple: 0.98,
});
text(s, "Different languages. One canvas.", M, 4.02, 8, 0.5, {
  fontSize: 18, color: MUTED,
});
text(s, "Try it on the function you've been avoiding wiring.", M, 4.62, 9, 0.4, {
  fontSize: 14.5, color: FAINT,
});

text(s, "polymuse.toeesh.gay", M, 5.22, 4, 0.3, {
  fontFace: MONO, fontSize: 11.5, color: BRIGHT, underline: { color: FAINT },
});
text(s, "github.com/toeeshchaudhary", M + 4.2, 5.22, 5, 0.3, {
  fontFace: MONO, fontSize: 11.5, color: BRIGHT, underline: { color: FAINT },
});

rule(s, M, 5.95, CW, BORDER);
text(s, "Built with Graftcode for the Build Without APIs Hackathon", M, 6.14, 8, 0.28, {
  fontSize: 10.5, color: FAINT, valign: "middle",
});
text(s, "Without Graftcode we would be building the runtime bridge, not the product.", M, 6.52, 9.5, 0.28, {
  fontSize: 10.5, color: FAINT, italic: true, valign: "middle",
});
page(s, 11);
s.addNotes(`3:05 — CLOSE (15 seconds)

Say: "Write the function. Skip the glue. Different languages, one canvas.

If you have a repo with two runtimes and a pile of glue, try it on one workflow. That is the whole ask."

Then stop. Do not add a feature list. Let the last line land.

If there is Q&A, go back to slide 5 for the loop, slide 8 for failure, or slide 10 for proof.`);

/* ── write ──────────────────────────────────────────────────────────────── */
pres.writeFile({ fileName: "Polymuse-pitch.pptx" }).then(() => {
  console.log("wrote Polymuse-pitch.pptx");
});
