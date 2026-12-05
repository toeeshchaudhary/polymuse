import { useRef } from "react";
import { cx } from "../../lib/ui";

/**
 * Drag handle between panes. `axis="x"` resizes widths (vertical bar), `"y"` heights.
 * `onResize` receives the delta from where the drag started; `invert` flips it for
 * panes anchored to the right/bottom edge.
 */
export function Resizer({
  axis,
  value,
  onResize,
  invert,
  label
}: {
  axis: "x" | "y";
  value: number;
  onResize: (next: number) => void;
  invert?: boolean;
  label: string;
}) {
  const start = useRef<{ pos: number; value: number } | null>(null);
  const step = 16;
  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={value}
      tabIndex={0}
      className={cx(
        "group relative z-10 shrink-0 focus-visible:outline-none",
        axis === "x" ? "-mx-[2px] w-[4px] cursor-col-resize" : "-my-[2px] h-[4px] cursor-row-resize"
      )}
      onKeyDown={(e) => {
        const dir = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
        if (!dir) return;
        e.preventDefault();
        onResize(value + dir * step * (invert ? -1 : 1));
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { pos: axis === "x" ? e.clientX : e.clientY, value };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const d = (axis === "x" ? e.clientX : e.clientY) - start.current.pos;
        onResize(start.current.value + (invert ? -d : d));
      }}
      onPointerUp={() => (start.current = null)}
    >
      <div
        className={cx(
          "absolute bg-accent opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100",
          axis === "x" ? "inset-y-0 left-[1px] w-[2px]" : "inset-x-0 top-[1px] h-[2px]"
        )}
      />
    </div>
  );
}
