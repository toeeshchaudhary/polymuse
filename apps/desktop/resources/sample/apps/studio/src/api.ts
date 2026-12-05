/** Typed calls to the back end. Every route here is served by a Polymuse workflow. */
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? data?.errors?.[0]?.message ?? `${method} ${url} failed (${res.status})`);
  return data as T;
}

export interface Note {
  id: number;
  title: string;
  body: string;
  tag: string;
  created_at: string;
}

export const listNotes = () => call<Note[]>("GET", "/api/notes");
export const addNote = (note: { title: string; body: string; tag: string }) => call<Note>("POST", "/api/notes", note);
export const deleteNote = (id: number) => call<{ changes: number }>("DELETE", `/api/notes/${id}`);

export interface TrainSettings {
  dataset: string;
  samples: number;
  hidden: number;
  epochs: number;
  learning_rate: number;
}

export interface TrainReport {
  id: number;
  summary: { dataset: string; hidden: number; epochs: number; learning_rate: number; accuracy: number; auc: number; final_loss: number };
  metrics: Record<string, number>;
  history: { epoch: number; loss: number; test_accuracy: number }[];
  image: string;
}

export interface Run {
  id: number;
  dataset: string;
  hidden: number;
  epochs: number;
  learning_rate: number;
  accuracy: number;
  auc: number | null;
  created_at: string;
}

export const train = (s: TrainSettings) => call<TrainReport>("POST", "/api/ml/train", s);
export const listRuns = () => call<Run[]>("GET", "/api/ml/runs");

export interface CityWeather {
  city: string;
  latest: number | null;
  min: number | null;
  max: number | null;
  average: number | null;
  readings: number;
}

export const weather = () => call<CityWeather[]>("GET", "/api/weather");
/** Runs the weather-log workflow now (it also runs on its schedule once switched on). */
export const fetchWeather = () => call<{ ok: boolean; outputs: Record<string, unknown> }>("POST", "/api/workflows/weather-log", { inputs: {} });
