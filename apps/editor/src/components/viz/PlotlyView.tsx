import { useEffect, useRef, useState } from "react";
import type { PlotlyFigure } from "./analyze";

/**
 * A live Plotly chart: hover, zoom, pan, legend toggles, PNG download. Plotly is large, so it
 * loads on first use. Figures keep their own trace colours; the page chrome follows the app's
 * dark theme so a Python figure doesn't arrive as a white slab.
 */
/** The two calls we use; plotly's own typings differ between its CJS and ESM shapes. */
interface PlotlyModule {
  react(el: HTMLElement, data: unknown[], layout: unknown, config: unknown): Promise<unknown>;
  purge(el: HTMLElement): void;
}
let plotly: Promise<PlotlyModule> | undefined;
const loadPlotly = () =>
  (plotly ??= import("plotly.js-dist-min").then((m) => {
    const mod = m as unknown as { default?: PlotlyModule } & PlotlyModule;
    return mod.default && typeof mod.default.react === "function" ? mod.default : mod;
  }));

const FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const AXIS = { gridcolor: "#2f2f2f", zerolinecolor: "#444", linecolor: "#3c3c3c", tickcolor: "#3c3c3c" };

function themed(layout: Record<string, unknown>, height: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...layout };
  delete out.template; // Python's default template is white; the app is dark.
  delete out.width; // fill the container
  out.height = height;
  out.autosize = true;
  out.paper_bgcolor = "rgba(0,0,0,0)";
  out.plot_bgcolor = "rgba(0,0,0,0)";
  out.font = { family: FONT, size: 11, color: "#c8c8c8", ...(layout.font as object) };
  // The toolbar floats at the top right on hover; keep the title left-aligned and below it.
  const title = layout.title;
  const hasTitle = typeof title === "string" ? !!title : !!(title as { text?: string } | undefined)?.text;
  if (hasTitle) {
    const t = typeof title === "string" ? { text: title } : (title as Record<string, unknown>);
    out.title = { x: 0, xref: "paper", xanchor: "left", y: 1, yref: "container", yanchor: "top", pad: { t: 30 }, ...t, font: { size: 13, color: "#e7e7e7", ...(t.font as object) } };
  }
  out.margin = { l: 48, r: 16, t: hasTitle ? 62 : 30, b: 40, ...(layout.margin as object) };
  // Colab-style hover: every series' value at the pointer's x, without hunting for a point.
  out.hovermode = layout.hovermode ?? "x unified";
  out.modebar = { bgcolor: "rgba(0,0,0,0)", color: "#7a7a7a", activecolor: "#e7e7e7", ...(layout.modebar as object) };
  out.hoverlabel = { bgcolor: "#202020", bordercolor: "#4a4a4a", font: { family: FONT, color: "#e7e7e7", size: 12 }, ...(layout.hoverlabel as object) };
  out.legend = { bgcolor: "rgba(0,0,0,0)", font: { color: "#b4b4b4" }, ...(layout.legend as object) };
  out.colorway = (layout.colorway as string[]) ?? ["#4daafc", "#89d185", "#e5c07b", "#c586c0", "#f48771", "#4ec9b0", "#d7ba7d", "#9cdcfe"];
  for (const k of Object.keys(out)) {
    if (/^[xy]axis\d*$/.test(k) || k === "xaxis" || k === "yaxis") out[k] = { ...AXIS, ...(out[k] as object) };
  }
  if (!Object.keys(out).some((k) => /^xaxis/.test(k))) out.xaxis = { ...AXIS };
  if (!Object.keys(out).some((k) => /^yaxis/.test(k))) out.yaxis = { ...AXIS };
  return out;
}

export function PlotlyView({ figure, height }: { figure: PlotlyFigure; height: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const el = host.current;
    void loadPlotly()
      .then((P) => {
        if (!alive || !el) return;
        return P.react(el, figure.data, themed(figure.layout, height), {
          responsive: true,
          displaylogo: false,
          displayModeBar: "hover",
          modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d", "toggleSpikelines", "hoverClosestCartesian", "hoverCompareCartesian"],
          toImageButtonOptions: { format: "png", filename: "plot", scale: 2 }
        });
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
      if (el) void loadPlotly().then((P) => P.purge(el));
    };
  }, [figure, height]);

  if (error) return <p className="text-[12px] text-error">Could not draw this chart: {error}</p>;
  return <div ref={host} className="w-full" style={{ height }} data-plotly-host />;
}
