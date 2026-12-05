/**
 * Polymuse demo: TypeScript business logic.
 *
 * Plain static methods with no HTTP, routing or MCP code. Built to CommonJS
 * (`dist/transformations.js`) because Graftcode Gateway hosts Node modules by
 * pointing `gg` at package.json.
 *
 * Wire convention (Graftcode Gateway 1.5 over MCP carries scalars only): a collection
 * argument arrives as JSON text and a collection result is returned as JSON text.
 * Polymuse encodes and decodes both sides, so on the canvas these are plain arrays.
 * Gateway's embedded Node has no `Intl`, so currency formatting is done by hand.
 *
 * The risk score is a toy heuristic for the demo, NOT a validated fraud model.
 */

function numbers(value: string | number[]): number[] {
  const items: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(items)) throw new TypeError("numbers must be a JSON array of numbers");
  return items.map(Number);
}

const SYMBOLS: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" };

/** 1234567.5 → "12,34,567.50" (Indian grouping) or "1,234,567.50" (thousands). */
function group(amount: number, indian: boolean): string {
  const [int, frac] = Math.abs(amount).toFixed(2).split(".");
  let head = int;
  let tail = "";
  if (indian && int.length > 3) {
    tail = "," + int.slice(-3);
    head = int.slice(0, -3);
    head = head.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  } else {
    head = head.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  return `${amount < 0 ? "-" : ""}${head}${tail}.${frac}`;
}

export class Transformations {
  /** Share of transactions flagged as anomalous, as a 0–100 score. */
  static calculateRiskScore(anomalyCount: number, transactionCount: number): number {
    const total = Number(transactionCount);
    if (total <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(0, (Number(anomalyCount) / total) * 100));
  }

  /** LOW < 10 ≤ MODERATE < 25 ≤ HIGH */
  static classifyRisk(score: number): string {
    const s = Number(score);
    if (s >= 25) {
      return "HIGH";
    }
    if (s >= 10) {
      return "MODERATE";
    }
    return "LOW";
  }

  /** Format an amount with its currency symbol (INR uses lakh/crore grouping). */
  static formatCurrency(amount: number, currency: string): string {
    const code = String(currency || "INR").toUpperCase();
    const symbol = SYMBOLS[code] ?? `${code} `;
    return `${symbol}${group(Number(amount), code === "INR")}`;
  }

  /** Ascending sort. Returns a JSON array. */
  static sortNumbers(values: string): string {
    return JSON.stringify([...numbers(values)].sort((a, b) => a - b));
  }

  /** Values strictly above the threshold. Returns a JSON array. */
  static filterAbove(values: string, threshold: number): string {
    const t = Number(threshold);
    return JSON.stringify(numbers(values).filter((n) => n > t));
  }

  static generateSummary(total: number, average: number, anomalyCount: number): string {
    return [
      `Total transaction value: ${Transformations.formatCurrency(total, "INR")}`,
      `Average transaction value: ${Transformations.formatCurrency(average, "INR")}`,
      `Unusual transactions: ${anomalyCount}`
    ].join("\n");
  }

  /** One-line verdict that combines the risk level with the score. */
  static generateRiskReport(level: string, score: number): string {
    return `Risk level: ${level} (${Number(score).toFixed(1)} / 100)`;
  }
}
