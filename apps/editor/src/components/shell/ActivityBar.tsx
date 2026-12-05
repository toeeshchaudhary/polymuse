import { Server, Files, FunctionSquare, Workflow, WandSparkles, Package } from "lucide-react";
import type { ComponentType } from "react";
import { isDesktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { useMuse } from "../../stores/muse";
import { useProject } from "../../stores/project";
import { useUi, type SideView } from "../../stores/ui";

interface Item {
  id: SideView;
  label: string;
  shortcut: string;
  Icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  desktopOnly?: boolean;
}

const ITEMS: Item[] = [
  { id: "explorer", label: "Explorer", shortcut: "Ctrl+Shift+E", Icon: Files, desktopOnly: true },
  { id: "services", label: "Services", shortcut: "Ctrl+Shift+G", Icon: Server },
  { id: "functions", label: "Functions", shortcut: "Ctrl+Shift+F", Icon: FunctionSquare },
  { id: "workflows", label: "Workflows", shortcut: "Ctrl+Shift+W", Icon: Workflow, desktopOnly: true },
  { id: "extensions", label: "Extensions", shortcut: "Ctrl+Shift+X", Icon: Package, desktopOnly: true },
  { id: "muse", label: "Muse (coding agent)", shortcut: "Ctrl+Shift+A", Icon: WandSparkles, desktopOnly: true }
];

export function ActivityBar() {
  const view = useUi((s) => s.sideView);
  const open = useUi((s) => s.sideOpen);
  const show = useUi((s) => s.showSide);
  const museBusy = useMuse((s) => s.busy);
  const failed = useProject((s) => Object.values(s.gateways).filter((g) => g.status === "failed").length);

  return (
    <nav aria-label="Views" className="flex w-12 shrink-0 flex-col items-center border-r border-border bg-panel pt-1">
      {ITEMS.filter((i) => isDesktop || !i.desktopOnly).map(({ id, label, shortcut, Icon }) => {
        const active = view === id && open;
        return (
          <button
            key={id}
            className={cx(
              "relative flex h-12 w-12 items-center justify-center",
              active ? "text-bright" : "text-faint hover:text-text"
            )}
            title={`${label} (${shortcut})`}
            aria-label={label}
            aria-pressed={active}
            onClick={() => show(id)}
          >
            {active && <span className="absolute inset-y-[10px] left-0 w-[2px] bg-bright" aria-hidden />}
            <Icon size={22} strokeWidth={1.5} />
            {id === "muse" && museBusy && !active && (
              <span className="absolute right-[11px] top-[11px] h-[7px] w-[7px] animate-pulse rounded-full bg-accent-text" aria-label="Muse is working" />
            )}
            {id === "services" && failed > 0 && (
              <span className="absolute right-[9px] top-[9px] flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-error px-1 text-[10px] font-semibold text-white">
                {failed}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
