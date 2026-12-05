/**
 * Decide how to show a value, the way a notebook cell does: an image, a chart, a table, text
 * or JSON. Pure functions; the React side lives in Visualize.tsx.
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface ImageSpec {
  /** Always a data: URL with an image MIME type, so it can only ever load as an image. */
  src: string;
  mime: string;
  bytes: number;
}

/** A chartable table: one label column (optional) and one or more numeric series. */
export interface Plot {
  rows: Record<string, string | number | null>[];
  labelKey: string | null;
  series: string[];
  /** Two numeric columns and no label: a scatter is the natural view. */
  xy: boolean;
}

/** A Plotly figure ({data, layout}): what plotly's fig.to_json() returns in Python. */
export interface PlotlyFigure {
  data: Record<string, unknown>[];
  layout: Record<string, unknown>;
}

export type Shape =
  | { kind: "empty" }
  | { kind: "plotly"; figure: PlotlyFigure }
  | { kind: "image"; image: ImageSpec }
  | { kind: "scalar"; value: string | number | boolean }
  | { kind: "text"; value: string }
  | { kind: "records"; value: Json[]; plot: Plot | null }
  | { kind: "json"; value: Json; plot: Plot | null };

const IMAGE_MIME = /^data:(image\/(?:png|jpeg|gif|webp|svg\+xml))(;base64)?,/i;
const LABEL_HINTS = ["label", "name", "symbol", "ticker", "category", "key", "date", "day", "month", "year", "time", "x", "id"];

/** Collections cross MCP as JSON text; undo that so "[1,2,3]" is a list again. */
export function decode(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!(t.startsWith("[") || t.startsWith("{"))) return v;
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
}

function dataUrlBytes(url: string): number {
  const comma = url.indexOf(",");
  const body = url.slice(comma + 1);
  return /;base64,/i.test(url.slice(0, comma + 1)) ? Math.floor((body.length * 3) / 4) : decodeURIComponent(body).length;
}

/** PNG/JPEG/SVG data URLs, raw SVG markup, and Jupyter-style {"image/png": base64} bundles. */
export function asImage(v: unknown): ImageSpec | null {
  if (typeof v === "string") {
    const s = v.trim();
    const m = IMAGE_MIME.exec(s);
    if (m) return { src: s, mime: m[1].toLowerCase(), bytes: dataUrlBytes(s) };
    if (/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(s)) {
      const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
      return { src, mime: "image/svg+xml", bytes: s.length };
    }
    return null;
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    for (const mime of ["image/png", "image/jpeg", "image/svg+xml", "image/gif", "image/webp"]) {
      const d = o[mime];
      if (typeof d !== "string") continue;
      if (mime === "image/svg+xml") return asImage(d);
      return asImage(d.startsWith("data:") ? d : `data:${mime};base64,${d.replace(/\s/g, "")}`);
    }
    if ((o.type === "image" || o.kind === "image") && typeof (o.src ?? o.data ?? o.url) === "string") return asImage(o.src ?? o.data ?? o.url);
  }
  return null;
}

const TRACE_KEYS = ["type", "x", "y", "z", "values", "lat", "lon", "r", "theta"];
/** {data: [traces], layout?} or a Jupyter bundle {"application/vnd.plotly.v1+json": figure}. */
export function asPlotly(v: unknown): PlotlyFigure | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o["application/vnd.plotly.v1+json"]) return asPlotly(decode(o["application/vnd.plotly.v1+json"]));
  const data = o.data;
  if (!Array.isArray(data) || !data.length) return null;
  if (!data.every((t) => t && typeof t === "object" && !Array.isArray(t) && TRACE_KEYS.some((k) => k in (t as object)))) return null;
  const extra = Object.keys(o).filter((k) => !["data", "layout", "frames", "config"].includes(k));
  if (extra.length) return null;
  const layout = o.layout && typeof o.layout === "object" && !Array.isArray(o.layout) ? (o.layout as Record<string, unknown>) : {};
  return { data: data as Record<string, unknown>[], layout };
}

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function plotRecords(rows: Record<string, unknown>[]): Plot | null {
  if (!rows.length) return null;
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const numeric = keys.filter((k) => rows.every((r) => r[k] == null || isNum(r[k])) && rows.some((r) => isNum(r[k])));
  if (!numeric.length) return null;
  const textual = keys.filter((k) => !numeric.includes(k) && rows.every((r) => r[k] == null || typeof r[k] === "string" || isNum(r[k])));
  const labelKey =
    LABEL_HINTS.map((h) => textual.find((k) => k.toLowerCase() === h)).find(Boolean) ??
    textual[0] ??
    // A numeric id/x column is a label, not a series.
    numeric.find((k) => ["id", "x", "index", "year"].includes(k.toLowerCase())) ??
    null;
  const series = numeric.filter((k) => k !== labelKey);
  if (!series.length) return null;
  const out = rows.map((r) => {
    const row: Record<string, string | number | null> = {};
    if (labelKey) row[labelKey] = r[labelKey] == null ? null : (r[labelKey] as string | number);
    for (const k of series) row[k] = isNum(r[k]) ? r[k] : null;
    return row;
  });
  return { rows: out, labelKey, series: series.slice(0, 8), xy: !labelKey && series.length === 2 };
}

/** Best-effort chart data for any value; null when there is nothing numeric to draw. */
export function toPlot(v: unknown): Plot | null {
  if (Array.isArray(v)) {
    if (!v.length) return null;
    if (v.every(isNum)) return { rows: v.map((y, i) => ({ "#": i + 1, value: y })), labelKey: "#", series: ["value"], xy: false };
    // [[x, y], ...] pairs
    if (v.every((p) => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1])))
      return { rows: (v as number[][]).map(([x, y]) => ({ x, y })), labelKey: null, series: ["x", "y"], xy: true };
    if (v.every(isObj)) return plotRecords(v as Record<string, unknown>[]);
    return null;
  }
  if (isObj(v)) {
    const entries = Object.entries(v);
    // {"AAPL": 22494, "MSFT": 40120}
    if (entries.length && entries.every(([, x]) => isNum(x)))
      return { rows: entries.map(([label, value]) => ({ label, value: value as number })), labelKey: "label", series: ["value"], xy: false };
    // {"AAPL": {"bought": 1, "sold": 2}, ...}
    if (entries.length && entries.every(([, x]) => isObj(x)))
      return plotRecords(entries.map(([label, x]) => ({ label, ...(x as Record<string, unknown>) })));
    // {"labels": [...], "values": [...]} and similar column layouts
    const arrays = entries.filter(([, x]) => Array.isArray(x));
    const nums = arrays.filter(([, x]) => (x as unknown[]).every(isNum));
    const labels = arrays.find(([, x]) => (x as unknown[]).every((y) => typeof y === "string"));
    if (nums.length && nums.every(([, x]) => (x as unknown[]).length === (nums[0][1] as unknown[]).length)) {
      const n = (nums[0][1] as unknown[]).length;
      const rows = Array.from({ length: n }, (_, i) => {
        const row: Record<string, string | number | null> = { label: labels ? ((labels[1] as string[])[i] ?? String(i + 1)) : i + 1 };
        for (const [k, x] of nums) row[k] = (x as number[])[i];
        return row;
      });
      return { rows, labelKey: "label", series: nums.map(([k]) => k).slice(0, 8), xy: false };
    }
  }
  return null;
}

export function analyze(raw: unknown): Shape {
  if (raw === undefined || raw === null || raw === "") return { kind: "empty" };
  const image = asImage(raw);
  if (image) return { kind: "image", image };
  const v = decode(raw);
  if (v !== raw) {
    const inner = asImage(v);
    if (inner) return { kind: "image", image: inner };
  }
  const fig = asPlotly(v);
  if (fig) return { kind: "plotly", figure: fig };
  if (typeof v === "string") return v.length > 80 || v.includes("\n") ? { kind: "text", value: v } : { kind: "scalar", value: v };
  if (typeof v === "number" || typeof v === "boolean") return { kind: "scalar", value: v };
  if (Array.isArray(v) && v.length && v.every(isObj)) return { kind: "records", value: v as Json[], plot: toPlot(v) };
  return { kind: "json", value: v as Json, plot: toPlot(v) };
}

/** A few words describing a value: "3 rows", "6 fields", "image (PNG, 42 KB)", or the value itself. */
export function summarize(raw: unknown, max = 60): string {
  const s = analyze(raw);
  switch (s.kind) {
    case "empty":
      return raw === "" ? '""' : "nothing";
    case "plotly": {
      const types = [...new Set(s.figure.data.map((t) => String(t.type ?? "scatter")))];
      return `interactive chart (${types.join(", ")})`;
    }
    case "image":
      return `image (${s.image.mime.replace("image/", "").replace("+xml", "").toUpperCase()}, ${kb(s.image.bytes)})`;
    case "scalar":
      if (typeof s.value === "string") return JSON.stringify(s.value.length > max ? `${s.value.slice(0, max - 1)}…` : s.value);
      return String(s.value);
    case "text":
      return `text (${s.value.length.toLocaleString()} chars)`;
    case "records":
      return `${s.value.length} row${s.value.length === 1 ? "" : "s"}`;
    case "json": {
      const v = s.value;
      if (Array.isArray(v)) {
        if (!v.length) return "empty list";
        if (v.length <= 6 && v.every((x) => isNum(x) || typeof x === "string")) {
          const t = JSON.stringify(v);
          if (t.length <= max) return t;
        }
        return `list of ${v.length}`;
      }
      if (isObj(v)) {
        const n = Object.keys(v).length;
        const t = JSON.stringify(v);
        return t.length <= Math.min(max, 48) ? t : `${n} field${n === 1 ? "" : "s"}`;
      }
      return String(v);
    }
  }
}

export function kb(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
