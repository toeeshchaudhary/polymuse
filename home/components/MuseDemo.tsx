"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Muse, replayed: the side panel works through a request while the canvas beside it fills
 * with the blocks Muse creates, then runs them. Three requests, each a different kind of
 * result. Server-rendered finished; the replay arms only when JavaScript runs and motion is
 * allowed, and starts when the demo scrolls into view.
 */

type Lang = "Python" | "TypeScript" | "Java" | "Input" | "Output";
const DOT: Record<Lang, string> = {
  Python: "#e5c07b",
  TypeScript: "#3178c6",
  Java: "#d07a2c",
  Input: "#8b8b8b",
  Output: "#8b8b8b"
};

interface Block {
  id: string;
  lang: Lang;
  title: string;
  fn: string;
  x: number;
  y: number;
  /** One line in the block's result footer once it has run. */
  result?: string;
  /** Output blocks render a small table or a value. */
  show?: { rows?: [string, string][]; head?: [string, string]; value?: string; note?: string };
  ms?: number;
}

type Beat =
  | { k: "say"; text: string }
  | { k: "tool"; text: string }
  | { k: "block"; id: string }
  | { k: "wire"; from: string; to: string }
  | { k: "run"; id: string }
  | { k: "done"; text: React.ReactNode; files: string[] };

interface Scenario {
  label: string;
  prompt: string;
  workflow: string;
  blocks: Block[];
  beats: Beat[];
}

const SCENARIOS: Scenario[] = [
  {
    label: "Score payments",
    prompt: "Flag the unusual payments in a list and give the whole batch a risk score.",
    workflow: "payment-risk",
    blocks: [
      { id: "in", lang: "Input", title: "Payments", fn: "array_input", x: 16, y: 146, result: "12 amounts", ms: 0 },
      {
        id: "flag",
        lang: "Python",
        title: "Find unusual",
        fn: "find_unusual",
        x: 212,
        y: 52,
        result: "[15000]",
        ms: 31
      },
      {
        id: "score",
        lang: "TypeScript",
        title: "Score the batch",
        fn: "score_batch",
        x: 408,
        y: 146,
        result: "8.3",
        ms: 9
      },
      {
        id: "out",
        lang: "Output",
        title: "Risk score",
        fn: "visual_output",
        x: 604,
        y: 130,
        show: { value: "8.3", note: "out of 100 · 1 of 12 unusual" }
      }
    ],
    beats: [
      {
        k: "say",
        text: "I'll find the outliers in Python and score the batch in TypeScript, then wire them together."
      },
      { k: "tool", text: "Created Python module risk-check" },
      { k: "block", id: "flag" },
      { k: "tool", text: "find_unusual(12 payments) → [15000]" },
      { k: "tool", text: "Created TypeScript module scoring" },
      { k: "block", id: "score" },
      { k: "tool", text: "score_batch(1, 12) → 8.3" },
      { k: "block", id: "in" },
      { k: "block", id: "out" },
      { k: "wire", from: "in", to: "flag" },
      { k: "wire", from: "in", to: "score" },
      { k: "wire", from: "flag", to: "score" },
      { k: "wire", from: "score", to: "out" },
      { k: "tool", text: "Saved workflow payment-risk: 4 blocks, 4 connections" },
      { k: "run", id: "in" },
      { k: "run", id: "flag" },
      { k: "run", id: "score" },
      { k: "run", id: "out" },
      { k: "tool", text: "Ran payment-risk: succeeded" },
      {
        k: "done",
        text: (
          <>
            One of the twelve payments is unusual and the batch scores <b>8.3 out of 100</b>. Change a payment on the
            canvas and press Run.
          </>
        ),
        files: [
          "modules/risk-check/risk_check.py",
          "modules/scoring/src/index.ts",
          "workflows/payment-risk.polymuse.json"
        ]
      }
    ]
  },
  {
    label: "Temperature table",
    prompt: "Convert these Celsius temperatures to Fahrenheit and show me a table.",
    workflow: "temperatures",
    blocks: [
      {
        id: "in",
        lang: "Input",
        title: "Temperatures (°C)",
        fn: "array_input",
        x: 60,
        y: 146,
        result: "5 values",
        ms: 0
      },
      {
        id: "conv",
        lang: "Python",
        title: "Celsius to Fahrenheit",
        fn: "c_to_f",
        x: 308,
        y: 146,
        result: "5 rows",
        ms: 4
      },
      {
        id: "out",
        lang: "Output",
        title: "Converted",
        fn: "visual_output",
        x: 556,
        y: 96,
        show: {
          head: ["°C", "°F"],
          rows: [
            ["-5", "23"],
            ["0", "32"],
            ["12", "53.6"],
            ["21", "69.8"],
            ["30", "86"]
          ]
        }
      }
    ],
    beats: [
      {
        k: "say",
        text: "One Python function does the conversion and returns labelled rows, so the result shows as a table."
      },
      { k: "tool", text: "Created Python module temps" },
      { k: "block", id: "conv" },
      { k: "tool", text: "c_to_f(list of 5) → 5 rows" },
      { k: "block", id: "in" },
      { k: "block", id: "out" },
      { k: "wire", from: "in", to: "conv" },
      { k: "wire", from: "conv", to: "out" },
      { k: "tool", text: "Saved workflow temperatures: 3 blocks, 2 connections" },
      { k: "run", id: "in" },
      { k: "run", id: "conv" },
      { k: "run", id: "out" },
      { k: "tool", text: "Ran temperatures: succeeded" },
      {
        k: "done",
        text: (
          <>
            Done. The table is on the canvas: <b>30 °C is 86 °F</b>. Add a temperature to the input and run it again.
          </>
        ),
        files: ["modules/temps/temps.py", "workflows/temperatures.polymuse.json"]
      }
    ]
  },
  {
    label: "Check an IBAN",
    prompt: "Check whether a bank account number (IBAN) is valid.",
    workflow: "iban-check",
    blocks: [
      {
        id: "in",
        lang: "Input",
        title: "Account number",
        fn: "text_input",
        x: 60,
        y: 146,
        result: '"GB82 WEST 1234…"',
        ms: 0
      },
      { id: "check", lang: "Java", title: "Validate IBAN", fn: "validate", x: 308, y: 146, result: "true", ms: 12 },
      {
        id: "out",
        lang: "Output",
        title: "Valid?",
        fn: "visual_output",
        x: 556,
        y: 130,
        show: { value: "true", note: "checksum 82 matches" }
      }
    ],
    beats: [
      { k: "say", text: "Java has solid big-number maths for the IBAN checksum, so I'll write the check there." },
      { k: "tool", text: "Created Java module iban" },
      { k: "block", id: "check" },
      { k: "tool", text: 'validate("GB82 WEST 1234 5698 7654 32") → true' },
      { k: "tool", text: 'validate("GB82 WEST 1234 5698 7654 33") → false' },
      { k: "block", id: "in" },
      { k: "block", id: "out" },
      { k: "wire", from: "in", to: "check" },
      { k: "wire", from: "check", to: "out" },
      { k: "tool", text: "Saved workflow iban-check: 3 blocks, 2 connections" },
      { k: "run", id: "in" },
      { k: "run", id: "check" },
      { k: "run", id: "out" },
      { k: "tool", text: "Ran iban-check: succeeded" },
      {
        k: "done",
        text: (
          <>
            The sample IBAN is <b>valid</b>, and changing its last digit makes it fail, so the check works both ways.
          </>
        ),
        files: ["modules/iban/src/main/java/Iban.java", "workflows/iban-check.polymuse.json"]
      }
    ]
  }
];

const STAGE = { w: 784, h: 380 };
const NODE_W = 164;
/** Wires leave from the result row and land on the title row, as in the app. */
const OUT_Y = 73;
const IN_Y = 30;
const PAUSE: Record<Beat["k"], number> = { say: 1100, tool: 650, block: 380, wire: 260, run: 420, done: 0 };

function Check() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M5.2 8.3l1.9 1.9 3.8-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MuseDemo() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [which, setWhich] = useState(0);
  const s = SCENARIOS[which];
  /** How many beats have happened. Server render: all of them. */
  const [t, setT] = useState(s.beats.length);
  const [armed, setArmed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [scale, setScale] = useState(1);
  const visible = useRef(false);

  // Fit the fixed-size stage to the canvas pane.
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const narrow = window.matchMedia("(max-width: 760px)");
    // On a phone the pane's height follows the stage, so only the width constrains it there.
    const fit = () => {
      const { width, height } = el.getBoundingClientRect();
      setScale(Math.min(1, (width - 24) / STAGE.w, narrow.matches ? 1 : (height - 24) / STAGE.h));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Arm the replay (reset to the start) only when motion is allowed; play when visible.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = root.current;
    if (!el) return;
    setArmed(true);
    setT(0);
    const io = new IntersectionObserver(
      ([e]) => {
        visible.current = e.isIntersecting;
        if (e.isIntersecting) setPlaying(true);
      },
      { threshold: 0.3 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The clock: one beat at a time, each with its own pause.
  useEffect(() => {
    if (!armed || !playing || t >= s.beats.length) return;
    const prev = t === 0 ? null : s.beats[t - 1];
    const id = window.setTimeout(() => setT((n) => n + 1), t === 0 ? 500 : PAUSE[prev!.k]);
    return () => window.clearTimeout(id);
  }, [armed, playing, t, s]);

  // Keep the newest line in view inside the panel (never scrolls the page).
  useEffect(() => {
    const el = log.current;
    if (el && armed) el.scrollTop = el.scrollHeight;
  }, [t, armed]);

  const choose = (i: number) => {
    setWhich(i);
    if (armed) {
      setT(0);
      setPlaying(true);
    } else setT(SCENARIOS[i].beats.length);
  };
  const replay = () => {
    setT(0);
    setPlaying(true);
  };

  // Fold the beats that have happened into what's on screen.
  const shown = s.beats.slice(0, t);
  const blocks = new Set(shown.filter((b) => b.k === "block").map((b) => (b as { id: string }).id));
  const wires = shown.filter((b): b is Extract<Beat, { k: "wire" }> => b.k === "wire");
  const ran = new Set(shown.filter((b) => b.k === "run").map((b) => (b as { id: string }).id));
  const done = shown.find((b): b is Extract<Beat, { k: "done" }> => b.k === "done");
  const busy = armed && t < s.beats.length;
  const next = busy && playing ? s.beats[t] : undefined;
  const running = next?.k === "run" ? next.id : undefined;
  const lastTool = busy && shown.at(-1)?.k === "tool" ? t - 1 : -1;
  const byId = new Map(s.blocks.map((b) => [b.id, b]));

  return (
    <div ref={root} className="muse-demo" data-armed={armed || undefined}>
      <div className="muse-demo-picker">
        <span id="muse-demo-pick">Try a request</span>
        <div role="group" aria-labelledby="muse-demo-pick">
          {SCENARIOS.map((sc, i) => (
            <button key={sc.label} type="button" aria-pressed={i === which} onClick={() => choose(i)}>
              {sc.label}
            </button>
          ))}
        </div>
        {armed && (
          <button type="button" className="muse-demo-replay" onClick={replay} disabled={busy && playing}>
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M12 1.8v2.9H9.1"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Replay
          </button>
        )}
      </div>

      <div className="muse-demo-window" aria-label={`Muse demo: ${s.prompt}`}>
        <div className="muse-demo-titlebar" aria-hidden="true">
          <span className="muse-demo-view">Muse</span>
          <span className="muse-demo-tab">
            <svg width="12" height="12" viewBox="0 0 16 16">
              <circle cx="4" cy="4" r="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <circle cx="12" cy="12" r="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M6 4h3a3 3 0 0 1 3 3v3" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
            {s.workflow}
          </span>
        </div>

        <div className="muse-demo-panel">
          <div ref={log} className="muse-demo-log">
            <p className="muse-who">You</p>
            <p className="muse-say">{s.prompt}</p>
            {shown.length > 0 && <p className="muse-who">Muse</p>}
            {shown.map((b, i) =>
              b.k === "say" ? (
                <p key={i} className="muse-say muse-in">
                  {b.text}
                </p>
              ) : b.k === "tool" ? (
                <p key={i} className="muse-tool muse-in" data-running={i === lastTool || undefined}>
                  {i === lastTool ? <span className="muse-spin" aria-hidden="true" /> : <Check />}
                  <span>{b.text}</span>
                </p>
              ) : b.k === "done" ? (
                <div key={i} className="muse-in">
                  <p className="muse-say muse-final">{b.text}</p>
                  <div className="muse-changes">
                    <div>
                      <span>Changed {b.files.length} files</span>
                      <em>Review</em>
                      <em>Undo turn</em>
                    </div>
                    <ul>
                      {b.files.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null
            )}
          </div>
          <div className="muse-demo-composer" aria-hidden="true">
            <span>{busy ? "Muse is working… (Esc to stop)" : "Describe what you want…"}</span>
            <small>your-model · Auto-edit</small>
          </div>
        </div>

        <div ref={canvas} className="muse-demo-canvas">
          <div className="muse-stage-fit" style={{ width: STAGE.w * scale, height: STAGE.h * scale }}>
            <div className="muse-stage" style={{ width: STAGE.w, height: STAGE.h, transform: `scale(${scale})` }}>
              <svg className="muse-wires" width={STAGE.w} height={STAGE.h} aria-hidden="true">
                {wires.map((w) => {
                  const a = byId.get(w.from)!;
                  const b = byId.get(w.to)!;
                  const x1 = a.x + NODE_W;
                  const y1 = a.y + OUT_Y;
                  const x2 = b.x;
                  const y2 = b.y + IN_Y;
                  const dx = Math.max(30, (x2 - x1) / 2);
                  return (
                    <path
                      key={`${w.from}-${w.to}`}
                      pathLength={1}
                      data-live={ran.has(w.from) || undefined}
                      d={`M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`}
                    />
                  );
                })}
              </svg>
              {s.blocks.map((b) =>
                blocks.has(b.id) ? (
                  <div
                    key={b.id}
                    className="muse-node"
                    data-kind={b.lang === "Output" ? "output" : undefined}
                    data-state={running === b.id ? "running" : ran.has(b.id) ? "ok" : undefined}
                    style={{ left: b.x, top: b.y, width: NODE_W }}
                  >
                    <div className="muse-node-head">
                      <i style={{ background: DOT[b.lang] }} />
                      <span>{b.lang === "Input" || b.lang === "Output" ? b.lang : `${b.lang} · MCP`}</span>
                      {ran.has(b.id) && (
                        <span className="muse-node-ok">
                          {b.ms !== undefined && `${b.ms}ms`} <Check />
                        </span>
                      )}
                    </div>
                    <strong>{b.title}</strong>
                    <code>{b.fn}</code>
                    {b.show ? (
                      ran.has(b.id) ? (
                        b.show.rows ? (
                          <table>
                            <thead>
                              <tr>
                                <th>{b.show.head![0]}</th>
                                <th>{b.show.head![1]}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {b.show.rows.map(([c, f]) => (
                                <tr key={c}>
                                  <td>{c}</td>
                                  <td>{f}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <div className="muse-node-value">
                            <b>{b.show.value}</b>
                            <small>{b.show.note}</small>
                          </div>
                        )
                      ) : (
                        <div className="muse-node-foot">Run to see output</div>
                      )
                    ) : (
                      <div className="muse-node-foot">
                        <code>{ran.has(b.id) ? b.result : ""}</code>
                        <code>result</code>
                      </div>
                    )}
                  </div>
                ) : null
              )}
              {/* Ports sit on top of the block borders, like the canvas handles. */}
            <svg className="muse-ports" width={STAGE.w} height={STAGE.h} aria-hidden="true">
              {wires.map((w) => {
                const a = byId.get(w.from)!;
                const b = byId.get(w.to)!;
                return (
                  <g key={`${w.from}-${w.to}`} data-live={ran.has(w.from) || undefined}>
                    <circle cx={a.x + NODE_W} cy={a.y + OUT_Y} r={3.5} />
                    <circle cx={b.x} cy={b.y + IN_Y} r={3.5} />
                  </g>
                );
              })}
            </svg>
            {blocks.size === 0 && <p className="muse-stage-empty">Blocks appear here as Muse builds them.</p>}
            </div>
          </div>
        </div>
      </div>
      <p className="muse-demo-caption">
        {done
          ? "Finished: every function was called and the workflow ran before Muse said it was done."
          : "A replay of a real Muse turn. In the app, every step is yours to inspect and undo."}
      </p>
    </div>
  );
}
