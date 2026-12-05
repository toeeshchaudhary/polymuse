"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

/** The transaction sample, drawn as three canvas nodes in the app's own vocabulary. */
const steps = [
  { lang: "Input", dot: "#8b8b8b", title: "Transactions", fn: "transactions", value: "12 amounts" },
  { lang: "Python", dot: "#e5c07b", title: "Detect outliers", fn: "detect_outliers", value: "[15000]" },
  { lang: "TypeScript", dot: "#3178c6", title: "Risk score", fn: "calculateRiskScore", value: "8.3 / 100" }
];
const STEP_MS = 650;

export function FlowPreview() {
  // `done` counts finished nodes; the server render (and reduced motion) shows the completed run.
  const [done, setDone] = useState(steps.length);
  const [armed, setArmed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const root = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const play = () => {
    clearTimeout(timer.current);
    setDone(0);
    setPlaying(true);
    const tick = (n: number) => {
      timer.current = setTimeout(() => {
        setDone(n);
        if (n < steps.length) tick(n + 1);
        else setPlaying(false);
      }, STEP_MS);
    };
    tick(1);
  };

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !root.current) return;
    setArmed(true);
    setDone(0);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        play();
      },
      { threshold: 0.6 }
    );
    io.observe(root.current);
    return () => {
      io.disconnect();
      clearTimeout(timer.current);
    };
  }, []);

  const running = playing && done < steps.length;
  const status = running
    ? `Running ${steps[done].fn}…`
    : done === steps.length
      ? `Run succeeded · ${steps.length} of ${steps.length} nodes`
      : "Waiting to run";

  return (
    <figure ref={root} className="flow-preview" aria-label="Illustrated run of the transaction sample">
      <div className="flow-bar">
        <span className="flow-tab">
          <Icon name="workflow" />
          transaction-analysis
        </span>
        {armed && (
          <button type="button" className="flow-replay" onClick={play} disabled={running}>
            <Icon name="replay" />
            Replay
          </button>
        )}
      </div>
      <ol className="flow-graph">
        {steps.map((s, i) => {
          const state = i < done ? "done" : i === done && running ? "running" : "pending";
          return (
            <li key={s.fn} className="flow-node" data-state={state} style={{ "--i": i } as React.CSSProperties}>
              <span className="flow-node-head">
                <i style={{ background: s.dot }} aria-hidden="true" />
                {s.lang}
                {state === "done" && <Icon name="check" size={11} className="flow-node-ok" />}
              </span>
              <strong>{s.title}</strong>
              <code>{s.fn}</code>
              <span className="flow-node-foot">
                result <code>{state === "done" ? s.value : "…"}</code>
              </span>
            </li>
          );
        })}
      </ol>
      <figcaption className="flow-foot">
        <span aria-live="polite">{status}</span>
        <Link href="/example">Inspect the scoring branch →</Link>
      </figcaption>
    </figure>
  );
}
