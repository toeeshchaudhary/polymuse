"use client";

import { useState } from "react";
import { Icon } from "./Icon";

const amounts = [1200, 1450, 1100, 980, 1340, 1250, 1180, 1420, 1600, 1150, 1240, 15000];
const mean = amounts.reduce((sum, n) => sum + n, 0) / amounts.length;
const deviation = Math.sqrt(amounts.reduce((sum, n) => sum + (n - mean) ** 2, 0) / amounts.length);

export default function SampleRun() {
  const [threshold, setThreshold] = useState(2);
  const [selected, inspect] = useState(11);
  const flagged = amounts.filter((n) => Math.abs(n - mean) / deviation > threshold);
  const score = (100 * flagged.length) / amounts.length;
  return (
    <section className="chapter" id="example">
      <div className="instrument">
        <div className="filebar">
          <Icon name="workflow" />
          transaction-analysis <span>Scoring preview · runs in your browser</span>
        </div>
        <div className="instrument-body">
          <div className="chart-title">
            Transaction amounts
            <span className="chart-key">
              <i aria-hidden="true" /> Within threshold <i aria-hidden="true" data-flagged /> Flagged
            </span>
          </div>
          <div className="ledger-bars" role="group" aria-label="Inspect a payment">
            {amounts.map((n, i) => (
              <button
                type="button"
                key={i}
                aria-label={"Inspect payment " + (i + 1) + ", amount " + n}
                aria-pressed={selected === i}
                onClick={() => inspect(i)}
              >
                <i data-flagged={flagged.includes(n) || undefined} style={{ height: (100 * n) / 15000 + "%" }} />
                <small>{i + 1}</small>
              </button>
            ))}
          </div>
          <div className="payment-detail" aria-live="polite">
            <strong>Payment {selected + 1}</strong>
            <code>{amounts[selected].toLocaleString("en-US")}</code>
            <span data-flagged={flagged.includes(amounts[selected]) || undefined}>
              {flagged.includes(amounts[selected]) ? "Flagged as an outlier" : "Within threshold"}
            </span>
          </div>
          <label htmlFor="threshold">
            Outlier threshold <output>{threshold.toFixed(1)} σ</output>
          </label>
          <input
            id="threshold"
            type="range"
            min="0.2"
            max="4"
            step="0.1"
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
          <dl className="results" aria-live="polite">
            <div>
              <dt>Flagged</dt>
              <dd>{flagged.length} / 12</dd>
            </div>
            <div>
              <dt>Risk score</dt>
              <dd>{score.toFixed(1)} / 100</dd>
            </div>
            <div>
              <dt>Classification</dt>
              <dd>{score >= 25 ? "HIGH" : score >= 10 ? "MODERATE" : "LOW"}</dd>
            </div>
          </dl>
        </div>
      </div>
      <aside className="lab-notes">
        <h2>Inspect the batch</h2>
        <p>Select a payment to read its amount and outlier status. The tallest bar is the 15,000 payment.</p>
        <h3>Adjust the sensitivity</h3>
        <p>
          Raising the threshold requires a larger deviation from the mean before an amount is flagged. At 4 σ, even the
          largest payment clears the check.
        </p>
        <button
          type="button"
          onClick={() => {
            setThreshold(2);
            inspect(11);
          }}
        >
          <Icon name="replay" />
          Reset sample
        </button>
      </aside>
    </section>
  );
}
