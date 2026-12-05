import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { cx, formatNumber } from "../../lib/ui";
import { analyze, kb, type Plot, type Shape } from "./analyze";
import { PlotlyView } from "./PlotlyView";

export type View = "plot" | "chart" | "table" | "json" | "image" | "text";
type ChartKind = "bar" | "line" | "area" | "scatter" | "pie";

/** Series colours: the app's blue first, then hues that stay distinct on the dark canvas. */
export const SERIES = ["#4daafc", "#89d185", "#e5c07b", "#c586c0", "#f48771", "#4ec9b0", "#d7ba7d", "#9cdcfe"];
const AXIS = { fill: "#9d9d9d", fontSize: 10 };
const HOT = "#f85149";

function short(n: number) {
  const a = Math.abs(n);
  if (a >= 1e9) return `${+(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${+(n / 1e3).toFixed(1)}k`;
  return String(+n.toFixed(2));
}

/** One or two values make a pointless chart; open those as a table (chart stays one click away for two). */
const tiny = (p: Plot | null) => !!p && p.rows.length * p.series.length <= 2;

function viewsFor(s: Shape): View[] {
  switch (s.kind) {
    case "plotly":
      return ["plot", "json"];
    case "image":
      return ["image"];
    case "text":
      return ["text"];
    case "records":
    case "json":
      if (!s.plot) return s.kind === "records" ? ["table", "json"] : ["json"];
      if (tiny(s.plot)) return s.plot.rows.length * s.plot.series.length === 1 ? ["table", "json"] : ["table", "chart", "json"];
      return ["chart", "table", "json"];
    default:
      return [];
  }
}

function autoKind(p: Plot): ChartKind {
  if (p.xy) return "scatter";
  const labels = p.labelKey ? p.rows.map((r) => r[p.labelKey!]) : [];
  const timeLike = p.labelKey && /date|time|day|month|year|week/i.test(p.labelKey);
  const sequence = labels.length > 1 && labels.every((l, i) => typeof l === "number" && (i === 0 || l > (labels[i - 1] as number)));
  return timeLike || (p.rows.length > 16 && sequence) || p.rows.length > 40 ? "line" : "bar";
}

/**
 * Notebook-style output: images inline, charts with real labels, tables, JSON. `prefer` picks
 * the first view; the user can switch. `compact` sizes it for a canvas node.
 */
export function Visualize({
  value,
  prefer,
  compact,
  highlight,
  renderJson
}: {
  value: unknown;
  prefer?: View;
  compact?: boolean;
  /** Custom JSON view (the inspector's collapsible tree); defaults to pretty-printed text. */
  renderJson?: (value: unknown) => React.ReactNode;
  /** Values to mark in a single-series chart (the Chart node's "highlight" input). */
  highlight?: Set<number>;
}) {
  const shape = useMemo(() => analyze(value), [value]);
  const views = viewsFor(shape);
  const plot = shape.kind === "records" || shape.kind === "json" ? shape.plot : null;
  const [view, setView] = useState<View | null>(null);
  const [kind, setKind] = useState<ChartKind | null>(null);
  const preferred = prefer === "chart" && tiny(plot) ? undefined : prefer;
  const active: View | undefined = view && views.includes(view) ? view : preferred && views.includes(preferred) ? preferred : views[0];
  const chartKind = kind ?? (plot ? autoKind(plot) : "bar");
  const height = compact ? 160 : 240;

  if (shape.kind === "empty") return <p className="text-[12px] text-muted">Empty</p>;
  if (shape.kind === "scalar")
    return (
      <div className={cx("break-words font-mono text-bright", compact ? "text-[15px]" : "text-[18px]")}>
        {typeof shape.value === "number" ? formatNumber(shape.value) : String(shape.value)}
      </div>
    );

  const kinds: ChartKind[] = plot ? (plot.xy ? ["scatter", "line"] : ["bar", "line", "area", ...(plot.series.length === 1 && plot.rows.length <= 24 ? (["pie"] as const) : [])]) : [];

  return (
    <div className="nodrag nowheel min-w-0">
      {(views.length > 1 || (active === "chart" && kinds.length > 1) || active === "image") && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1 text-[11px]">
          {views.length > 1 &&
            views.map((v) => (
              <Chip key={v} on={active === v} onClick={() => setView(v)}>
                {v === "json" ? "JSON" : v === "plot" ? "Interactive" : v[0].toUpperCase() + v.slice(1)}
              </Chip>
            ))}
          {active === "chart" && kinds.length > 1 && (
            <>
              <span className="mx-1 h-3 w-px bg-border" aria-hidden />
              {kinds.map((k) => (
                <Chip key={k} on={chartKind === k} onClick={() => setKind(k)}>
                  {k[0].toUpperCase() + k.slice(1)}
                </Chip>
              ))}
            </>
          )}
          {active === "image" && shape.kind === "image" && (
            <>
              <span className="text-faint">
                {shape.image.mime.replace("image/", "").replace("+xml", "").toUpperCase()} · {kb(shape.image.bytes)}
              </span>
              <a className="ml-auto text-accent-text hover:underline" href={shape.image.src} download={`plot.${shape.image.mime.includes("svg") ? "svg" : shape.image.mime.split("/")[1]}`}>
                Save
              </a>
            </>
          )}
        </div>
      )}

      {active === "image" && shape.kind === "image" && (
        <img src={shape.image.src} alt="Plot returned by the function" className={cx("block w-full rounded-sm bg-white object-contain", compact ? "max-h-[220px]" : "max-h-[420px]")} />
      )}

      {active === "plot" && shape.kind === "plotly" && (
        <div style={{ width: compact ? 340 : "100%" }}>
          <PlotlyView figure={shape.figure} height={compact ? 240 : 340} />
        </div>
      )}

      {active === "text" && shape.kind === "text" && (
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-obsidian p-2 font-mono text-[12px] leading-relaxed text-text">{shape.value}</pre>
      )}

      {active === "chart" && plot && (
        <div style={{ width: compact ? 300 : "100%", height }}>
          <ChartView plot={plot} kind={chartKind} highlight={highlight} compact={compact} />
        </div>
      )}

      {active === "table" && <TableView shape={shape} plot={plot} compact={compact} />}

      {active === "json" && renderJson && renderJson(shape.kind === "records" || shape.kind === "json" ? shape.value : shape.kind === "plotly" ? shape.figure : value)}
      {active === "json" && !renderJson && (
        <pre className={cx("overflow-auto rounded-sm bg-obsidian p-2 font-mono text-[12px] leading-snug text-text", compact ? "max-h-56" : "max-h-80")}>
          {JSON.stringify(shape.kind === "records" || shape.kind === "json" ? shape.value : shape.kind === "plotly" ? shape.figure : value, null, 2)}
        </pre>
      )}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx("rounded-sm px-1.5 py-px leading-[1.5]", on ? "bg-selected text-bright" : "text-muted hover:bg-hover hover:text-text")}
    >
      {children}
    </button>
  );
}

function ChartTip({ active, payload, label, labelKey }: { active?: boolean; payload?: { name?: string; value?: unknown; color?: string; payload?: Record<string, unknown> }[]; label?: unknown; labelKey: string | null }) {
  if (!active || !payload?.length) return null;
  const head = labelKey ? (payload[0].payload?.[labelKey] ?? label) : null;
  return (
    <div className="rounded border border-border-strong bg-[#202020] px-2 py-1 text-[12px] leading-[1.45] shadow-[0_6px_16px_rgba(0,0,0,0.45)]">
      {head != null && <div className="text-muted">{String(head)}</div>}
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-1.5">
          {payload.length > 1 && <span className="h-2 w-2 rounded-[1px]" style={{ background: p.color }} aria-hidden />}
          {payload.length > 1 && <span className="text-muted">{p.name}</span>}
          <span className="font-semibold text-bright">{typeof p.value === "number" ? formatNumber(p.value) : String(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

function ChartView({ plot, kind, highlight, compact }: { plot: Plot; kind: ChartKind; highlight?: Set<number>; compact?: boolean }) {
  const { rows, labelKey, series } = plot;
  const multi = series.length > 1;
  // Click a legend entry to hide or show that series.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else if (n.size < series.length - 1) n.add(k);
      return n;
    });
  // Long series get a zoom slider under the chart.
  const brush =
    !compact && rows.length > 12 && labelKey ? <Brush dataKey={labelKey} height={18} stroke="#4a4a4a" fill="#1f1f1f" travellerWidth={8} tickFormatter={() => ""} /> : null;
  const margin = { top: 6, right: 8, bottom: 0, left: -6 };
  const xAxis = labelKey ? (
    <XAxis dataKey={labelKey} tick={AXIS} stroke="#3c3c3c" tickLine={false} interval="preserveStartEnd" minTickGap={8} />
  ) : null;
  const yAxis = <YAxis tick={AXIS} stroke="#3c3c3c" tickLine={false} width={44} tickFormatter={(n: number) => short(n)} />;
  const grid = <CartesianGrid stroke="#2c2c2c" vertical={false} />;
  const tip = <Tooltip cursor={{ fill: "rgba(255,255,255,0.05)", stroke: "#4a4a4a" }} isAnimationActive={false} wrapperStyle={{ outline: "none", zIndex: 10 }} content={<ChartTip labelKey={labelKey} />} />;
  const legend = multi ? (
    <Legend
      iconSize={8}
      iconType="square"
      wrapperStyle={{ fontSize: 11, color: "#b4b4b4", paddingTop: compact ? 0 : 4, cursor: "pointer" }}
      onClick={(e: { dataKey?: unknown }) => typeof e.dataKey === "string" && toggle(e.dataKey)}
      formatter={(v: string) => <span style={{ color: hidden.has(v) ? "#6b6b6b" : "#b4b4b4", textDecoration: hidden.has(v) ? "line-through" : undefined }}>{v}</span>}
    />
  ) : null;

  if (kind === "pie") {
    const k = series[0];
    return (
      <ResponsiveContainer>
        <PieChart>
          <Pie data={rows} dataKey={k} nameKey={labelKey ?? undefined} innerRadius="45%" outerRadius="80%" stroke="#1f1f1f" isAnimationActive={false}>
            {rows.map((_, i) => (
              <Cell key={i} fill={SERIES[i % SERIES.length]} />
            ))}
          </Pie>
          {tip}
          <Legend iconSize={8} iconType="square" layout="vertical" align="right" verticalAlign="middle" wrapperStyle={{ fontSize: 11, color: "#b4b4b4" }} />
        </PieChart>
      </ResponsiveContainer>
    );
  }
  if (kind === "scatter") {
    const [x, y] = plot.xy ? series : [labelKey ?? series[0], series[labelKey ? 0 : 1] ?? series[0]];
    return (
      <ResponsiveContainer>
        <ScatterChart margin={margin}>
          {grid}
          <XAxis dataKey={x} type="number" name={x} tick={AXIS} stroke="#3c3c3c" tickLine={false} tickFormatter={(n: number) => short(n)} />
          <YAxis dataKey={y} type="number" name={y} tick={AXIS} stroke="#3c3c3c" tickLine={false} width={44} tickFormatter={(n: number) => short(n)} />
          {tip}
          <Scatter data={rows} fill={SERIES[0]} isAnimationActive={false} />
        </ScatterChart>
      </ResponsiveContainer>
    );
  }
  if (kind === "line" || kind === "area") {
    const Chart = kind === "line" ? LineChart : AreaChart;
    return (
      <ResponsiveContainer>
        <Chart data={rows} margin={margin}>
          {grid}
          {xAxis}
          {yAxis}
          {tip}
          {legend}
          {brush}
          {series.map((k, i) =>
            kind === "line" ? (
              <Line key={k} dataKey={k} hide={hidden.has(k)} stroke={SERIES[i % SERIES.length]} strokeWidth={1.75} dot={rows.length <= 30 ? { r: 2.5 } : false} isAnimationActive={false} connectNulls />
            ) : (
              <Area key={k} dataKey={k} hide={hidden.has(k)} stroke={SERIES[i % SERIES.length]} fill={SERIES[i % SERIES.length]} fillOpacity={0.18} strokeWidth={1.5} isAnimationActive={false} connectNulls />
            )
          )}
        </Chart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer>
      <BarChart data={rows} margin={margin}>
        {grid}
        {xAxis}
        {yAxis}
        {tip}
        {legend}
        {brush}
        {series.map((k, i) => (
          <Bar key={k} dataKey={k} hide={hidden.has(k)} fill={SERIES[i % SERIES.length]} fillOpacity={0.85} radius={[2, 2, 0, 0]} isAnimationActive={false} activeBar={false}>
            {!multi && highlight?.size
              ? rows.map((r, j) => <Cell key={j} fill={highlight.has(r[k] as number) ? HOT : SERIES[0]} fillOpacity={highlight.has(r[k] as number) ? 1 : 0.8} />)
              : null}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function cellText(c: unknown) {
  if (c == null) return "";
  if (typeof c === "number") return formatNumber(c);
  if (typeof c === "string") return c;
  return JSON.stringify(c);
}

function TableView({ shape, plot, compact }: { shape: Shape; plot: Plot | null; compact?: boolean }) {
  let rows: Record<string, unknown>[] = [];
  if (shape.kind === "records") rows = shape.value as Record<string, unknown>[];
  else if (plot) rows = plot.rows;
  else if (shape.kind === "json" && Array.isArray(shape.value)) rows = shape.value.map((v) => ({ value: v }));
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return (
    <div className={cx("overflow-auto rounded border border-border", compact ? "max-h-56" : "max-h-80")}>
      <table className="w-full border-collapse font-mono text-[12px]">
        <thead className="sticky top-0 bg-[#2b2b2b] text-muted">
          <tr>
            {cols.map((c) => (
              <th key={c} className="whitespace-nowrap px-2 py-1 text-left font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 500).map((r, i) => (
            <tr key={i} className="border-t border-border">
              {cols.map((c) => (
                <td key={c} className={cx("whitespace-nowrap px-2 py-0.5 text-text", typeof r[c] === "number" && "text-right tabular-nums")}>
                  {cellText(r[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 500 && <p className="px-2 py-1 text-[11.5px] text-muted">Showing 500 of {rows.length.toLocaleString()} rows.</p>}
    </div>
  );
}
