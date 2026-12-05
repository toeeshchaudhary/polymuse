import type { ReactNode } from "react";

/** View title row (uppercase, as in the category standard) with hover actions. */
export function SideHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="group flex h-[35px] shrink-0 items-center pl-5 pr-2">
      <h2 className="flex-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{title}</h2>
      <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover:opacity-100">{children}</div>
    </div>
  );
}

export function SideIconButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      className="flex h-[22px] w-[22px] items-center justify-center rounded text-muted hover:bg-hover hover:text-bright disabled:opacity-40"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** Collapsible section inside a view (e.g. "Project modules", "External MCP"). */
export function SideSection({
  title,
  open,
  onToggle,
  actions,
  children
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-border first:border-t-0">
      <div className="group flex h-[22px] items-center pr-2">
        <button className="flex h-full flex-1 items-center gap-1 pl-1.5 text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-text" onClick={onToggle} aria-expanded={open}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className={open ? "rotate-90 transition-transform" : "transition-transform"}>
            <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          {title}
        </button>
        {actions && <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover:opacity-100">{actions}</div>}
      </div>
      {open && children}
    </section>
  );
}
