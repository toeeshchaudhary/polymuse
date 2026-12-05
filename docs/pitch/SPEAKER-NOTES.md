# Speaker notes — Polymuse

The deck is eleven slides. The core pitch is **2:55**; four slides are optional
if you have more time. Every number here is one you can defend: six runtimes,
one verified workflow, zero mocked nodes. Do not add users, revenue or benchmarks that
the repo cannot support.

## The pitch in one breath

> Polymuse is a visual IDE where the unit is a function, not an API. You write a
> plain function in Python, TypeScript, Java or .NET. Graftcode hosts it
> unchanged, Polymuse discovers it as a typed node, and you wire it into a
> workflow and run it. No routes, no schemas, no clients. It is for the developer
> who owns the function and the analyst who needs the answer.

If you remember nothing else, remember the order: **problem → who → how → demo →
proof → ask**.

## Run sheet

### Core path — 2:55

| # | Slide | Time | What it does |
|---|-------|------|--------------|
| 01 | Different languages. One canvas. | 0:00–0:08 | Hook. Name the polyglot reality. |
| 02 | Every function has a second job: wiring | 0:08–0:30 | Make the glue visible. |
| 03 | Built for the people who own the glue | 0:30–0:48 | Developer + analyst. |
| 04 | The pieces finally exist | 0:48–1:02 | Why now, and the comparison. |
| 05 | Write the function. We do the rest. | 1:02–1:22 | The five-step loop. |
| 07 | Demo | 1:22–2:02 | The proof. Slow down here. |
| 09 | The workflow becomes the backend | 2:02–2:20 | The expansion. |
| 10 | What we've proven — and what's next | 2:20–2:40 | Credibility and roadmap. |
| 11 | Write the function. Skip the glue. | 2:40–2:55 | The ask. Stop. |

### Full path — 3:20

Add **06 What the canvas gives you** after 05, and **08 A partial run never
looks like a success** after 07. Both are optional; both add credibility.

| # | Slide | Time |
|---|-------|------|
| 06 | What the canvas gives you | 1:22–1:37 |
| 08 | A partial run never looks like a success | 2:17–2:32 |

## Slide by slide

### 01 · Different languages. One canvas. — 0:00

**Say:** “Python for the model. TypeScript for the product. Java for the
billing. Every team I meet has this shape, and every team pays for the glue
between them. Polymuse deletes that glue.”

**Then:** “In the next three minutes: the problem, who it is for, the product, a
live demo, and what we proved.”

**Point at:** the three-node strip at the bottom. Let the language dots do the
talking.

**Do not** explain MCP yet. The first ten seconds are about recognition, not
architecture.

### 02 · Every function has a second job: wiring — 0:08

**Say:** “The function is four lines. Around it we write a route, a request
schema, a response schema, a typed client, error mapping, retries. Then we do it
again for the next language.”

**Point at:** the code panel. “This is real glue. It is not the product, but it
is what the team maintains.”

**Land:** “Three languages, six one-way bridges, and zero lines of that are the
thing we set out to build.”

**Do not** read the code aloud. Let people scan it.

**Transition:** “Who feels this most?”

### 03 · Built for the people who own the glue — 0:30

**Say:** “Two people. The developer who owns the function, and the analyst who
needs the answer.

The developer lives here all day. They want to write the function and see it
become a node, not fill in an API form. The analyst does not care about runtimes.
They wire the nodes, press run, and read the trace.

The first one installs it. The second one makes it a team tool.”

**If asked who pays:** “It starts bottom-up with the developer. The team lead
with the integration backlog is the buyer.”

**Do not** list the languages again. Slide 01 did that.

### 04 · The pieces finally exist — 0:48

**Say:** “This problem is not new. What is new is that the pieces exist.

One: polyglot is normal. Two: MCP gives us a runtime contract, so we do not
hand-write schemas. Three: Graftcode hosts the function itself, in six runtimes,
unchanged.

REST makes you design the API first. Workflow tools make you compose their
blocks. We compose your functions.”

**Point at:** the three comparison rows at the bottom. Say the comparison out
loud; do not make the audience read all three.

**Transition:** “Here is what that looks like in the product.”

### 05 · Write the function. We do the rest. — 1:02

**Say:** “You write a normal static method. Save it. The Gateway hosts it.
Polymuse calls `tools/list`, discovers it, and it is a typed node. Drag it next
to the others, connect the ports, press Ctrl+Enter.

No route. No schema. No client. The function is the unit.”

**Point at:** the five nodes in order: Write, Host, Discover, Wire, Run.

**Do not** explain Kahn or the DAG here. Execution gets its own moment in the
demo.

### 06 · What the canvas gives you — 1:22 (optional)

**Say:** “Discovery is live: save, refresh, node. Composition is typed: a string
cannot land in `number[]` by accident. Execution is isolated: one branch can fail
and the other keeps going. Every node keeps its inputs, outputs, timing and raw
response. You can mix MCP with a generated Graft in the same graph.

This is local-first. Install it, open a folder, work offline. Workflows are JSON
you can commit.”

**Do not** walk all six rows like a checklist. Pick discovery, typing and trace.

### 07 · Demo: payment risk across two languages — 1:37

This is the slide where the pitch is won or lost. Slow down. Narrate what you
are doing before you do it.

**Before the talk:** open `transaction-analysis`, run it once, and leave the
Python and TypeScript Gateways green in Services. Clear the selection. The app
should already be on this screen when you advance.

**Choreography:**

1. **Point at the graph.** “Python on the left, TypeScript on the right, one
   canvas.”
2. **Press Ctrl+Enter.** Wait for the run. Point at the status bar: “Run
   succeeded.”
3. **Click Detect Outliers.** The inspector shows resolved inputs, threshold 2,
   output `[15,000]`.
4. **Say:** “The outlier is found before anything is scored. That is the Python
   function.”
5. **Click Calculate Risk Score.** “The same transaction now scores HIGH in
   TypeScript. No client, no API call in the code.”
6. **Live discovery.** Open `analytics.py`, add `calculate_median`, save. Restart
   the Python Gateway, refresh Services. Drag the new node, wire it, run.
   “Nothing in Polymuse was edited. It discovered the function.”

**If a Gateway is slow:** narrate the wait. “`tools/list` is running; this is the
MCP round trip.” Do not apologise.

**Fallback:** if the live edit fails, stay on the screenshot and the trace. The
screenshot is the same graph. Never debug on stage for more than fifteen seconds.

### 08 · A partial run never looks like a success — 2:17 (optional)

**Say:** “Most demos only show the happy path. Stop the Python Gateway mid-run
and this is what you get: failed, blocked, and one independent branch that still
finishes. The run ends partial. It never renders as success. Restart the Gateway
and it reconnects by itself.”

**Point at:** the red `failed`, amber `blocked`, green `succeeded`, and the
`run · partial` line.

**Why it matters:** this is the trust slide. Keep it if you have twenty seconds.

### 09 · The workflow becomes the backend — 2:32

**Say:** “The canvas is not the end. The workflow is a backend. Ask Muse for an
app, and it writes the UI around the workflow. The app calls `runWorkflow`, and
every call shows up in the same trace.

One workflow, three clients: a UI, a script, an agent. No extra API to maintain.”

**Point at:** the `runWorkflow('transaction-analysis', { values })` block.

**Verified:** Score returns `LOW`. Do not claim a marketplace yet.

### 10 · What we've proven — and what's next — 2:50

**Say:** “Six runtimes through a real Gateway. One cross-language workflow, end
to end. Zero mocked nodes in the workflow. And when it fails, it fails honestly.

Next: apps generated around workflows, team workspaces, and a library of reusable
Grafts. It spreads bottom-up: one developer, one shared workflow, one team
backend.”

**Point at:** the three numbers, then the three next items.

**Honesty guardrail:** the six and the zero are the proof. Do not invent usage
numbers.

### 11 · Write the function. Skip the glue. — 3:05

**Say:** “Write the function. Skip the glue. Different languages, one canvas.

If you have a repo with two runtimes and a pile of glue, try it on one workflow.
That is the whole ask.”

**Then stop.** Do not add a feature list. Let the last line land.

**If Q&A:** go back to slide 05 for the loop, slide 08 for failure, or slide 10
for proof.

## Demo checklist

Before you walk on:

- [ ] Desktop app is open on the Sample project.
- [ ] `transaction-analysis` is the active workflow.
- [ ] Both Gateways are green in Services: Python `8102`, TypeScript `8105`.
- [ ] `Ctrl+Enter` has produced one successful run.
- [ ] The inspector is on `Detect Outliers` with `[15,000]` visible, or cleared.
- [ ] `analytics.py` is open in a tab, cursor at the end of the class.
- [ ] `calculate_median` is **not** in the file yet (for the live-discovery beat).
- [ ] Font size is large enough to read from the back of the room.
- [ ] Notifications are off. Discord presence is off.

During the demo:

- Say what you are about to click, then click.
- One click per sentence. Do not stack actions.
- If something fails, say what failed and move on. The trace is the product.

## Q&A prep

**“What is Graftcode?”**
A Gateway that hosts a module in its own runtime and exposes its functions over
MCP. We use it as the runtime bridge; we do not rebuild it. That is why we can
support six languages on day one.

**“What is MCP?”**
The Model Context Protocol. A standard way to list and call tools at runtime. We
use `tools/list` to discover functions, so there is no schema or client to
hand-write.

**“How is this different from n8n / Node-RED / Zapier?”**
They compose pre-built integrations, or blocks inside one runtime. We compose
*your* functions, unchanged, across runtimes. The node is the function, not a
SaaS action.

**“How is this different from an API gateway?”**
An API gateway assumes you already designed the API. Polymuse starts before
that: the function is the interface. There is no route to design.

**“Do I need to know every language?”**
No. You need the runtime installed. The developer writes in the language they
already use; the analyst only wires nodes.

**“What about auth, scaling, production?”**
Local-first today: Gateways are local, the execution host bridges MCP sessions.
Team sync and hosted runs are the next step. We are not claiming production
multi-tenant scale yet.

**“Why desktop?”**
The Gateways and runtimes are local. A desktop shell gives us process management,
a real terminal and offline work without asking anyone to upload code.

**“What is the business model?”**
Open-core hypothesis: the local IDE is free; team workspaces and hosted runs are
paid. We have not priced it yet. Do not invent numbers.

**“What did you build vs. what did Graftcode do?”**
Graftcode hosts the function and speaks MCP. We built the canvas, the typed node
model, the DAG engine, the inspector, the workflow runtime, Muse and the desktop
shell.

**“What happens if a Gateway dies?”**
The run ends partial. Failed nodes are red, downstream is blocked, independent
branches finish. Restart reconnects and re-discovers.

**“Can I use my own functions?”**
Yes: a project folder of modules, one folder per language, and a Gateway per
module. Save, refresh, the node appears.

**“What is next?”**
Apps from workflows (Muse), team workspaces, and a Graft library. The wedge is
the developer; the expansion is the team backend.

## Delivery notes

- **One idea per slide.** If you are explaining two things, you have lost the
  room. The slide title is the idea; the rest is evidence.
- **Pause after “wiring.”** Let the problem land before you solve it.
- **Do not read the slide.** The audience reads faster than you speak. Say the
  sentence the slide does not contain.
- **Point, then step back.** Point at the node or the code, say the line, drop
  your hand. Do not keep pointing.
- **Slow down in the demo.** The demo is the proof; silence is fine while the run
  completes. Narrate the wait instead of filling it with “umm.”
- **Honesty is the brand.** No fake users, no fake metrics, no “we’re the first.”
  The deck’s credibility comes from the six runtimes and the zero mocked nodes.
- **If you have 2:30:** skip 06 and 08, shorten 09 to one sentence. The core is
  01 → 02 → 03 → 05 → 07 → 11.

## Practice lines (Hinglish, for rehearsal only)

Say these in English on stage; use these to remember the beat.

1. **Open:** “Python, TypeScript, Java — har team ke paas yeh shape hai. Glue sab
   pay karte hain. Polymuse woh glue hata deta hai.”
2. **Problem:** “Function chhota hai. Uske around route, schema, client — wahi
   product ban jata hai. Asli function kho jata hai.”
3. **Who:** “Do log: developer jo function likhta hai, aur analyst jo usko run
   karta hai. Pehla install karta hai, doosra team tool bana deta hai.”
4. **Why now:** “MCP ne contract de diya, Graftcode function host kar leta hai.
   Ab sirf compose karne ki jagah chahiye thi — wahi Polymuse hai.”
5. **How:** “Function likho, save karo, node ban gaya. Wire karo, Ctrl+Enter.
   Koi route, schema, client nahi.”
6. **Capabilities:** “Live discovery, typed ports, isolated failures, full trace,
   MCP + Graft, local-first.”
7. **Demo:** “Outlier pehle Python mein pakda, phir TypeScript mein score hua.
   Aur naya function add kiya — Polymuse ko chhua bhi nahi.”
8. **Failure:** “Gateway band karo toh run partial dikhta hai — success nahi.”
9. **Backend:** “Workflow hi backend hai. App usko call karta hai, trace same
   rehta hai.”
10. **Proof:** “Chhe runtimes, ek workflow end-to-end, zero mocked nodes. Aage: apps,
    teams, Graft library.”
11. **Close:** “Function likho. Glue chhodo. Ek workflow pe try karo.”
