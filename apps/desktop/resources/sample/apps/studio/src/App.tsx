import { useEffect, useState } from "react";
import {
  addNote,
  deleteNote,
  fetchWeather,
  listNotes,
  listRuns,
  train,
  weather,
  type CityWeather,
  type Note,
  type Run,
  type TrainReport,
  type TrainSettings
} from "./api";

type Tab = "notes" | "train" | "weather";

export function App() {
  const [tab, setTab] = useState<Tab>("train");
  return (
    <main>
      <header>
        <h1>Polymuse Studio</h1>
        <p className="lede">A full-stack app whose whole back end is Polymuse workflows. Open them on the canvas to see each request run.</p>
        <nav role="tablist">
          {(
            [
              ["train", "Train a model"],
              ["notes", "Notes"],
              ["weather", "Weather"]
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      {tab === "train" && <Train />}
      {tab === "notes" && <Notes />}
      {tab === "weather" && <Weather />}
    </main>
  );
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ------------------------------------------------------------------ training

function Train() {
  const [s, setS] = useState<TrainSettings>({ dataset: "moons", samples: 400, hidden: 16, epochs: 600, learning_rate: 0.5 });
  const [report, setReport] = useState<TrainReport | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => listRuns().then(setRuns).catch((e) => setError(message(e)));
  useEffect(() => void refresh(), []);

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setReport(await train(s));
      await refresh();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const num = (k: keyof TrainSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) });

  return (
    <section>
      <form className="grid" onSubmit={go}>
        <label>
          Dataset
          <select value={s.dataset} onChange={(e) => setS({ ...s, dataset: e.target.value })}>
            {["moons", "circles", "blobs", "spiral"].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          Samples
          <input type="number" min={40} max={5000} value={s.samples} onChange={num("samples")} />
        </label>
        <label>
          Hidden units
          <input type="number" min={2} max={256} value={s.hidden} onChange={num("hidden")} />
        </label>
        <label>
          Epochs
          <input type="number" min={1} max={5000} value={s.epochs} onChange={num("epochs")} />
        </label>
        <label>
          Learning rate
          <input type="number" step="any" min={0.001} max={5} value={s.learning_rate} onChange={num("learning_rate")} />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? "Training…" : "Train"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}

      {report && (
        <div className="result">
          <img src={report.image} alt={`Decision boundary on ${report.summary.dataset}`} />
          <div>
            <div className="cards">
              {(["accuracy", "precision", "recall", "f1", "auc"] as const).map((k) => (
                <div key={k} className="card">
                  <span>{k}</span>
                  <strong>{(report.metrics[k] * 100).toFixed(1)}%</strong>
                </div>
              ))}
            </div>
            <h3>Training</h3>
            <LineChart rows={report.history} />
          </div>
        </div>
      )}

      <h2>Past runs</h2>
      {runs.length ? (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Dataset</th>
              <th>Hidden</th>
              <th>Epochs</th>
              <th>Rate</th>
              <th>Accuracy</th>
              <th>AUC</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>{r.dataset}</td>
                <td>{r.hidden}</td>
                <td>{r.epochs}</td>
                <td>{r.learning_rate}</td>
                <td>{(r.accuracy * 100).toFixed(1)}%</td>
                <td>{r.auc?.toFixed(3) ?? "–"}</td>
                <td>{r.created_at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">No runs yet. Train one above, or run the ml-training workflow on the canvas.</p>
      )}
    </section>
  );
}

/** Loss (left axis) and test accuracy (right axis) per epoch, as plain SVG. */
function LineChart({ rows }: { rows: TrainReport["history"] }) {
  const w = 520;
  const h = 200;
  const pad = 32;
  if (rows.length < 2) return null;
  const maxEpoch = rows[rows.length - 1].epoch;
  const maxLoss = Math.max(...rows.map((r) => r.loss)) || 1;
  const x = (e: number) => pad + ((w - 2 * pad) * e) / maxEpoch;
  const yLoss = (v: number) => h - pad - ((h - 2 * pad) * v) / maxLoss;
  const yAcc = (v: number) => h - pad - (h - 2 * pad) * v;
  const line = (f: (r: TrainReport["history"][number]) => number) => rows.map((r, k) => `${k ? "L" : "M"}${x(r.epoch).toFixed(1)},${f(r).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Loss and test accuracy per epoch" className="chart">
      <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} className="axis" />
      <path d={line((r) => yLoss(r.loss))} className="loss" />
      <path d={line((r) => yAcc(r.test_accuracy))} className="acc" />
      <text x={pad} y={14}>
        loss
      </text>
      <text x={w - pad} y={14} textAnchor="end">
        test accuracy
      </text>
      <text x={w - pad} y={h - 10} textAnchor="end">
        epoch {maxEpoch}
      </text>
    </svg>
  );
}

// ------------------------------------------------------------------ notes

function Notes() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState({ title: "", body: "", tag: "general" });
  const [error, setError] = useState<string | null>(null);

  const refresh = () => listNotes().then(setNotes).catch((e) => setError(message(e)));
  useEffect(() => void refresh(), []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await addNote(draft);
      setDraft({ title: "", body: "", tag: draft.tag });
      await refresh();
    } catch (err) {
      // The notes-create workflow answers 400 with its own message when the title is missing.
      setError(message(err));
    }
  };

  return (
    <section>
      <form className="stack" onSubmit={add}>
        <input aria-label="Title" placeholder="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        <textarea aria-label="Note" placeholder="Write something…" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
        <div className="row">
          <input aria-label="Tag" placeholder="tag" value={draft.tag} onChange={(e) => setDraft({ ...draft, tag: e.target.value })} />
          <button type="submit">Add note</button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      <ul className="notes">
        {notes.map((n) => (
          <li key={n.id}>
            <div>
              <strong>{n.title}</strong> <span className="tag">{n.tag}</span>
              {n.body && <p>{n.body}</p>}
              <small>{n.created_at}</small>
            </div>
            <button aria-label={`Delete ${n.title}`} onClick={() => deleteNote(n.id).then(refresh, (e) => setError(message(e)))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      {!notes.length && <p className="empty">No notes yet.</p>}
    </section>
  );
}

// ------------------------------------------------------------------ weather

function Weather() {
  const [rows, setRows] = useState<CityWeather[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => weather().then(setRows).catch((e) => setError(message(e)));
  useEffect(() => void refresh(), []);

  const fetchNow = async () => {
    setBusy(true);
    setError(null);
    try {
      await fetchWeather();
      await refresh();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.latest ?? 0)));

  return (
    <section>
      <p>
        The <code>weather-log</code> workflow calls the Open-Meteo API for each city (through <code>weather-cities</code> and <code>weather-now</code>) and stores the readings. Switch its schedule on in Polymuse to
        log every 30 minutes.
      </p>
      <button onClick={fetchNow} disabled={busy}>
        {busy ? "Fetching…" : "Fetch now"}
      </button>
      {error && <p role="alert">{error}</p>}
      {rows.length ? (
        <table>
          <thead>
            <tr>
              <th>City</th>
              <th>Latest</th>
              <th />
              <th>Min</th>
              <th>Max</th>
              <th>Average</th>
              <th>Readings</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.city}>
                <td>{r.city}</td>
                <td>{r.latest ?? "–"} °C</td>
                <td className="bar">
                  <span style={{ width: `${(Math.abs(r.latest ?? 0) / max) * 100}%` }} />
                </td>
                <td>{r.min ?? "–"}</td>
                <td>{r.max ?? "–"}</td>
                <td>{r.average ?? "–"}</td>
                <td>{r.readings}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">No readings yet. Press Fetch now.</p>
      )}
    </section>
  );
}
