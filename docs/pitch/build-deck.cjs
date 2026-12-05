const pptxgen = require("pptxgenjs");
const { applyTheme } = require(process.argv[2] + "/scripts/apply_theme.js");
const THEME = { name: "Polymuse", headFontFace: "Calibri", bodyFontFace: "Calibri",
  colors: { dk1: "111111", lt1: "FFFFFF", dk2: "3A3A3A", lt2: "F1F1F1", accent1: "111111", accent2: "6B6B6B", accent3: "9A9A9A", accent4: "C4C4C4", accent5: "2B6CB0", accent6: "D9822B", hlink: "2B6CB0", folHlink: "6B6B6B" } };
const pres = new pptxgen(); pres.layout = "LAYOUT_WIDE"; // 13.33 x 7.5
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "Polymuse"; const C = pres.SchemeColor;

pres.defineSlideMaster({ title: "DARK", background: { color: C.text1 }, objects: [], slideNumber: { x: 12.3, y: 6.95, color: C.accent3, fontSize: 10 },
  placeholders: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.2, w: 11.7, h: 1.6, fontSize: 54, bold: true, color: C.background1, valign: "top", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 4.0, w: 11.7, h: 1.2, fontSize: 22, color: C.accent4, valign: "top", margin: 0 }, text: "" } } ] });
pres.defineSlideMaster({ title: "LIGHT", background: { color: C.background1 }, objects: [], slideNumber: { x: 12.3, y: 6.95, color: C.accent3, fontSize: 10 },
  placeholders: [ { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 0.55, w: 11.7, h: 1.0, fontSize: 38, bold: true, color: C.text1, valign: "top", margin: 0 }, text: "" } } ] });

const T = (s, t, o) => s.addText(t, Object.assign({ isTextBox: true, margin: 0, fontFace: "Calibri", color: C.text1 }, o));
const card = (s, name, x, y, w, h, head, body) => {
  s.addShape(pres.ShapeType.roundRect, { x, y, w, h, fill: { color: C.background2 }, line: { type: "none" }, rectRadius: 0.1, objectName: name + " card" });
  T(s, head, { x: x + 0.3, y: y + 0.28, w: w - 0.6, h: 0.5, fontSize: 22, bold: true, objectName: name + " head" });
  T(s, body, { x: x + 0.3, y: y + 0.9, w: w - 0.6, h: h - 1.1, fontSize: 16, color: C.text2, valign: "top", objectName: name + " body" });
};

pres.addSection({ title: "Open" });
let s = pres.addSlide({ masterName: "DARK", sectionTitle: "Open" });
s.addText("Polymuse", { placeholder: "title" });
s.addText("Different languages. One canvas.\nBuilt with Graftcode for the Build Without APIs Hackathon.", { placeholder: "body" });
s.addNotes("0:00. Hook: Python for data, Java for enterprise, TypeScript for apps. Combining them normally costs endpoints, schemas and clients.");

s = pres.addSlide({ masterName: "LIGHT", sectionTitle: "Open" });
s.addText("Glue code costs more than the logic", { placeholder: "title" });
[["3", "languages in a typical stack"], ["3", "API layers: routes, schemas, clients"], ["0", "of them are the product"]].forEach(([n, l], i) => {
  const x = 0.8 + i * 4.0;
  T(s, n, { x, y: 2.2, w: 3.6, h: 1.8, fontSize: 110, bold: true, objectName: `stat ${i + 1}` });
  T(s, l, { x, y: 4.1, w: 3.4, h: 0.9, fontSize: 18, color: C.text2, valign: "top", objectName: `stat label ${i + 1}` });
});
T(s, "Replace these placeholder figures with your own numbers.", { x: 0.8, y: 6.5, w: 8, h: 0.4, fontSize: 12, color: C.accent3, italic: true, objectName: "note" });
s.addNotes("Problem slide. Swap the stats for something you can defend, e.g. lines of glue code in a past project.");

pres.addSection({ title: "Product" });
s = pres.addSlide({ masterName: "LIGHT", sectionTitle: "Product" });
s.addText("The unit is a function, not an endpoint", { placeholder: "title" });
const steps = [["Write", "A plain function in Python or TypeScript"], ["Host", "Graftcode Gateway serves it unchanged"], ["Discover", "MCP tools/list turns it into a typed node"], ["Wire", "Drag nodes, connect typed ports"], ["Run", "Dependency-aware engine, full trace"]];
steps.forEach(([h, b], i) => {
  const x = 0.8 + i * 2.38;
  s.addShape(pres.ShapeType.ellipse, { x, y: 2.5, w: 0.7, h: 0.7, fill: { color: C.text1 }, line: { type: "none" }, objectName: `step ${i + 1} badge` });
  T(s, String(i + 1), { x, y: 2.5, w: 0.7, h: 0.7, fontSize: 20, bold: true, color: C.background1, align: "center", valign: "middle", objectName: `step ${i + 1} num` });
  T(s, h, { x, y: 3.45, w: 2.1, h: 0.5, fontSize: 24, bold: true, objectName: `step ${i + 1} head` });
  T(s, b, { x, y: 4.0, w: 2.1, h: 1.4, fontSize: 16, color: C.text2, valign: "top", objectName: `step ${i + 1} body` });
});
s.addNotes("0:20 to 1:00. Show analytics.py and transformations.ts: plain static methods, no Flask, no Express, no routes.");

s = pres.addSlide({ masterName: "LIGHT", sectionTitle: "Product" });
s.addText("What you can do on the canvas", { placeholder: "title" });
card(s, "discover", 0.8, 1.9, 3.7, 2.2, "Discover", "Every exposed method becomes a typed node. Add a function, refresh, it appears.");
card(s, "compose", 4.8, 1.9, 3.7, 2.2, "Compose", "Type-checked connections. Cycles and double-wired inputs are refused.");
card(s, "execute", 8.8, 1.9, 3.7, 2.2, "Execute", "Failures block only their downstream. Independent branches keep running.");
card(s, "inspect", 0.8, 4.4, 3.7, 2.2, "Inspect", "Inputs, outputs, timings, retries and the raw response for every node.");
card(s, "mix", 4.8, 4.4, 3.7, 2.2, "Mix transports", "One graph calls Python over MCP and TypeScript over MCP and a generated Graft.");
card(s, "keep", 8.8, 4.4, 3.7, 2.2, "Keep it", "Local-first projects, autosave, JSON import and export, undo, command palette.");
s.addNotes("1:00 to 2:00. Walk the function library, then the graph, then press Ctrl+Enter.");

pres.addSection({ title: "Proof" });
s = pres.addSlide({ masterName: "LIGHT", sectionTitle: "Proof" });
s.addText("Demo: payment risk across two languages", { placeholder: "title" });
s.addShape(pres.ShapeType.roundRect, { x: 0.8, y: 1.9, w: 7.2, h: 4.5, fill: { color: C.background2 }, line: { type: "none" }, rectRadius: 0.1, objectName: "screenshot placeholder" });
T(s, "Drop a screenshot of the canvas here", { x: 0.8, y: 1.9, w: 7.2, h: 4.5, fontSize: 16, color: C.accent3, align: "center", valign: "middle", objectName: "screenshot hint" });
T(s, [
  { text: "Python computes the statistics", options: { bullet: true, breakLine: true } },
  { text: "TypeScript scores the risk", options: { bullet: true, breakLine: true } },
  { text: "15,000 is flagged as an outlier", options: { bullet: true, breakLine: true } },
  { text: "Add a Python function live and it becomes a node", options: { bullet: true } } ],
  { x: 8.4, y: 1.9, w: 4.1, h: 4.5, fontSize: 18, color: C.text2, valign: "top", paraSpaceAfter: 14, objectName: "demo points" });
s.addNotes("2:00 to 2:40. Run, click Detect Outliers, show the chart. Then the live discovery step from docs/DEMO.md.");

s = pres.addSlide({ masterName: "LIGHT", sectionTitle: "Proof" });
s.addText("Failures are honest", { placeholder: "title" });
card(s, "down", 0.8, 1.9, 5.7, 3.4, "Stop a Gateway", "Within seconds it turns red. Python nodes fail with SERVICE_UNAVAILABLE and everything downstream is blocked.");
card(s, "partial", 6.8, 1.9, 5.7, 3.4, "Run ends partial", "The independent branch still succeeds. Never a false success. Restart the Gateway and it reconnects and re-discovers.");
s.addNotes("Optional if time allows. Failure demo from docs/DEMO.md.");

s = pres.addSlide({ masterName: "LIGHT", sectionTitle: "Proof" });
s.addText("Workflows become the back end of real apps", { placeholder: "title" });
T(s, "Ask Muse for “a web app that scores payments with my transaction-analysis workflow”. The generated app calls the workflow through /api/workflows, and every call shows up in the run trace.", { x: 0.8, y: 1.9, w: 6.2, h: 2.6, fontSize: 20, color: C.text2, valign: "top", objectName: "app copy" });
T(s, "const run = await runWorkflow(\n  \"transaction-analysis\",\n  { values }\n);\nres.json({ risk: run.outputs.risk_out });", { x: 7.4, y: 1.9, w: 5.1, h: 2.6, fontSize: 16, fontFace: "Courier New", color: C.background1, fill: { color: C.text1 }, margin: 0.3, valign: "middle", objectName: "code sample" });
s.addNotes("Verified end to end with a scripted model: Score returns Risk level LOW and the run appears in the trace.");

pres.addSection({ title: "Close" });
s = pres.addSlide({ masterName: "DARK", sectionTitle: "Close" });
s.addText("Write the function. Skip the glue.", { placeholder: "title" });
s.addText("polymuse.toeesh.gay\ngithub.com/toeeshchaudhary", { placeholder: "body" });
s.addNotes("2:40. Without Graftcode we would be building the runtime bridge, not the product. Check the links before presenting.");

pres.writeFile({ fileName: "Polymuse-pitch.pptx" }).then(() => applyTheme("Polymuse-pitch.pptx", THEME)).then(() => console.log("ok"));
