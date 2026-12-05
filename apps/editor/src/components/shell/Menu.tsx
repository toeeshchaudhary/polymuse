import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "../../lib/ui";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}
export type MenuEntry = MenuItem | "separator" | { heading: string };

/**
 * A fixed-position menu rendered in a portal (never clipped by a scrolling parent).
 * Keyboard: arrows move, Enter selects, Escape closes.
 */
export function Menu({ x, y, entries, onClose, minWidth = 220 }: { x: number; y: number; entries: MenuEntry[]; onClose: () => void; minWidth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  // Keep inside the viewport.
  const left = Math.min(x, window.innerWidth - minWidth - 8);
  const top = Math.min(y, window.innerHeight - 40);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="fixed z-[60] max-h-[70vh] overflow-y-auto rounded-md border border-border-strong bg-[#202020] py-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
      style={{ left, top, minWidth }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }}
    >
      {entries.map((e, i) =>
        e === "separator" ? (
          <div key={i} className="mx-2 my-1 border-t border-border-strong" />
        ) : "heading" in e ? (
          <div key={i} className="px-3 pb-1 pt-1.5 text-[11px] font-semibold text-muted">
            {e.heading}
          </div>
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={e.disabled}
            className={cx(
              "flex w-full items-center gap-2.5 px-3 py-[5px] text-left text-[13px] outline-none disabled:opacity-40",
              e.danger ? "text-error hover:bg-error/15 focus:bg-error/15" : "text-text hover:bg-accent hover:text-white focus:bg-accent focus:text-white"
            )}
            onClick={() => {
              onClose();
              e.onSelect();
            }}
          >
            <span className="flex w-4 shrink-0 justify-center opacity-90">{e.icon}</span>
            <span className="min-w-0 flex-1 truncate">{e.label}</span>
            {e.hint && <span className="ml-4 shrink-0 text-[12px] opacity-70">{e.hint}</span>}
          </button>
        )
      )}
    </div>,
    document.body
  );
}
