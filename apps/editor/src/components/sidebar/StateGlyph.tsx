import { AlertTriangle, Circle, CircleCheck, Loader2, XCircle } from "lucide-react";

export type GlyphState = "ok" | "busy" | "warn" | "error" | "idle";

/** Status as icon shape + colour + accessible label (never colour alone). */
export function StateGlyph({ state, label, size = 14 }: { state: GlyphState; label: string; size?: number }) {
  const p = { size, strokeWidth: 2, "aria-label": label, role: "img" as const };
  return (
    <span className="flex shrink-0 items-center" title={label}>
      {state === "ok" ? (
        <CircleCheck {...p} className="text-success" />
      ) : state === "busy" ? (
        <Loader2 {...p} className="animate-spin text-accent-text" />
      ) : state === "warn" ? (
        <AlertTriangle {...p} className="text-warn" />
      ) : state === "error" ? (
        <XCircle {...p} className="text-error" />
      ) : (
        <Circle {...p} className="text-faint" />
      )}
    </span>
  );
}
