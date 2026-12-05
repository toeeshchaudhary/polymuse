import { describe, expect, it } from "vitest";
import { analyze, asImage, asPlotly, summarize, toPlot } from "./analyze";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("analyze", () => {
  it("recognises images in every form a function might return", () => {
    expect(analyze(PNG).kind).toBe("image");
    expect(analyze('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>').kind).toBe("image");
    expect(analyze({ "image/png": PNG.split(",")[1] }).kind).toBe("image");
    expect(analyze(JSON.stringify({ type: "image", src: PNG })).kind).toBe("image");
  });

  it("only ever produces image data URLs", () => {
    expect(asImage("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(asImage("javascript:alert(1)")).toBeNull();
    const svg = asImage("<svg onload=alert(1)></svg>");
    expect(svg?.src.startsWith("data:image/svg+xml")).toBe(true);
  });

  it("decodes JSON text (the MCP wire convention) before deciding", () => {
    const s = analyze('[{"symbol":"AAPL","value":22494},{"symbol":"MSFT","value":40120}]');
    expect(s.kind).toBe("records");
    expect(s.kind === "records" && s.plot?.labelKey).toBe("symbol");
  });

  it("charts records with a label column and numeric series", () => {
    const p = toPlot([
      { label: "AAPL", bought: 22494, sold: 0 },
      { label: "MSFT", bought: 40120, sold: 16492 }
    ]);
    expect(p?.labelKey).toBe("label");
    expect(p?.series).toEqual(["bought", "sold"]);
  });

  it("charts keyed objects, plain lists, column layouts and xy pairs", () => {
    expect(toPlot({ AAPL: 1, MSFT: 2 })?.rows).toEqual([
      { label: "AAPL", value: 1 },
      { label: "MSFT", value: 2 }
    ]);
    expect(toPlot([3, 1, 2])?.series).toEqual(["value"]);
    expect(toPlot({ labels: ["a", "b"], values: [1, 2] })?.rows[1]).toEqual({ label: "b", values: 2 });
    expect(toPlot([[1, 2], [3, 4]])?.xy).toBe(true);
  });

  it("does not chart things with nothing numeric", () => {
    expect(toPlot([{ name: "a" }, { name: "b" }])).toBeNull();
    expect(toPlot({ a: "x" })).toBeNull();
  });
});

describe("summarize", () => {
  it("describes values in a few words", () => {
    expect(summarize('[{"id":1},{"id":2},{"id":3}]')).toBe("3 rows");
    expect(summarize("[45000,75,12]")).toBe("[45000,75,12]");
    expect(summarize(PNG)).toMatch(/^image \(PNG, \d+ B\)$/);
    expect(summarize(42)).toBe("42");
    expect(summarize("AAPL")).toBe('"AAPL"');
    expect(summarize({ tradeCount: 3, openPositions: 2, buyValue: 62614, sellValue: 16492, netCashFlow: -46122, positions: [] })).toBe("6 fields");
  });
});

describe("plotly figures", () => {
  const fig = { data: [{ type: "scatter", x: [1, 2, 3], y: [4, 5, 6], name: "AAPL" }], layout: { title: { text: "Close" } } };

  it("detects fig.to_json() output, as text or object", () => {
    expect(analyze(JSON.stringify(fig)).kind).toBe("plotly");
    expect(analyze(fig).kind).toBe("plotly");
    expect(summarize(JSON.stringify(fig))).toBe("interactive chart (scatter)");
  });

  it("accepts a Jupyter bundle and traces without a type", () => {
    expect(asPlotly({ "application/vnd.plotly.v1+json": fig })?.data).toHaveLength(1);
    expect(asPlotly({ data: [{ x: [1], y: [2] }] })).not.toBeNull();
  });

  it("leaves ordinary objects with a data field alone", () => {
    expect(asPlotly({ data: [{ id: 1, name: "a" }] })).toBeNull();
    expect(asPlotly({ data: [{ x: [1] }], total: 3 })).toBeNull();
    expect(asPlotly({ data: [] })).toBeNull();
  });
});
