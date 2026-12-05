import { useRef, useState } from "react";
import { ChevronDown, Copy, DoorOpen, FileDown, FileUp, FolderOpen, FolderPlus, LayoutTemplate, Package, PackagePlus, Plus, Search, Trash2, Workflow } from "lucide-react";
import type { WorkspaceSummary } from "@polymuse/persistence";
import {
  TEMPLATES,
  deleteWorkspace,
  duplicateWorkspace,
  exportCurrent,
  importFromFile,
  listWorkspaces,
  newWorkspace,
  openSaved,
  openTemplate
} from "../../lib/workspace-actions";
import { closeProject, createSampleProject, newWorkflowFile, openProjectDialog, openProjectPath } from "../../lib/project-actions";
import { desktop } from "../../lib/desktop";
import { useEditor } from "../../stores/editor";
import { useProject } from "../../stores/project";
import { useUi } from "../../stores/ui";
import { useWorkspace } from "../../stores/workspace";
import { Mark } from "./Mark";
import { Menu, type MenuEntry } from "./Menu";

const ICON = { size: 15, strokeWidth: 1.75 };

export function TitleBar() {
  const project = useProject((s) => s.project);
  const recent = useProject((s) => s.recent);
  const name = useWorkspace((s) => s.name);
  const workflowPath = useEditor((s) => s.workflowPath);
  const setPalette = useUi((s) => s.setPalette);
  const setNewModule = useUi((s) => s.setNewModuleDialog);
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // Windows/Linux draw native window controls over the right edge (titleBarOverlay).
  const overlay = desktop && desktop.platform !== "darwin" ? 140 : 0;
  const macInset = desktop?.platform === "darwin" ? 78 : 0;

  const open = async (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    let entries: MenuEntry[];
    if (desktop) {
      entries = [
        { label: "Open folder…", icon: <FolderOpen {...ICON} />, onSelect: () => void openProjectDialog() },
        { label: "Create sample project", icon: <FolderPlus {...ICON} />, onSelect: () => void createSampleProject() },
        ...(project
          ? ([
              "separator",
              { label: "New module…", icon: <PackagePlus {...ICON} />, onSelect: () => setNewModule(true) },
              { label: "New workflow", icon: <Workflow {...ICON} />, onSelect: () => void newWorkflowFile() },
              { label: "Extensions", hint: "Ctrl+Shift+X", icon: <Package {...ICON} />, onSelect: () => useUi.getState().showSide("extensions") },
              "separator",
              { label: "Close project", icon: <DoorOpen {...ICON} />, onSelect: () => void closeProject() }
            ] as MenuEntry[])
          : []),
        ...(recent.length ? (["separator", { heading: "Recent" }] as MenuEntry[]) : []),
        ...recent.slice(0, 6).map((p) => ({ label: p, onSelect: () => void openProjectPath(p) }))
      ];
    } else {
      const saved: WorkspaceSummary[] = await listWorkspaces().catch(() => []);
      const currentId = useWorkspace.getState().id;
      entries = [
        { label: "New workflow", icon: <Plus {...ICON} />, onSelect: () => void newWorkspace() },
        { label: "Duplicate", icon: <Copy {...ICON} />, onSelect: () => void duplicateWorkspace() },
        { label: "Import JSON…", icon: <FileUp {...ICON} />, onSelect: () => file.current?.click() },
        { label: "Export JSON (no credentials)", icon: <FileDown {...ICON} />, onSelect: exportCurrent },
        "separator",
        { heading: "Templates" },
        ...TEMPLATES.map((t) => ({ label: t.name, hint: "template", icon: <LayoutTemplate {...ICON} />, onSelect: () => void openTemplate(t.id) })),
        ...(saved.length ? (["separator", { heading: "Saved" }] as MenuEntry[]) : []),
        ...saved.slice(0, 12).flatMap((w) => [
          { label: w.id === currentId ? `${w.name} (open)` : w.name, hint: `${w.nodeCount} nodes`, icon: <Workflow {...ICON} />, onSelect: () => void openSaved(w.id) }
        ]),
        ...(saved.length > 1
          ? ([
              "separator",
              {
                label: `Delete "${name}"`,
                icon: <Trash2 {...ICON} />,
                danger: true,
                onSelect: () => void deleteWorkspace(currentId)
              }
            ] as MenuEntry[])
          : [])
      ];
    }
    setMenu({ x: r.left, y: r.bottom + 2, entries });
  };

  const title = desktop ? (project ? project.manifest.name : "No folder open") : "Workflow";
  const context = desktop ? (workflowPath ? workflowPath.replace(/^workflows\//, "") : "") : name;

  return (
    <header
      className="pm-drag flex h-[34px] shrink-0 items-center border-b border-border bg-panel pl-2.5 text-[13px]"
      style={{ paddingRight: overlay + 8, paddingLeft: macInset || undefined }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Mark size={15} className="mr-1 shrink-0 text-bright" />
        <button
          className="flex items-center gap-1 rounded px-1.5 py-[3px] text-text hover:bg-hover"
          onClick={(e) => void open(e)}
          aria-haspopup="menu"
          aria-label={desktop ? "Project menu" : "Workflow menu"}
        >
          <span className="max-w-[200px] truncate">{title}</span>
          <ChevronDown size={13} strokeWidth={1.75} className="text-muted" />
        </button>
      </div>

      <button
        className="flex h-[24px] w-[min(520px,40vw)] items-center gap-2 rounded-md border border-border-strong bg-toolbar px-2.5 text-[12.5px] text-muted hover:border-[#4a4a4a] hover:text-text"
        onClick={() => setPalette(true)}
        title="Command palette (Ctrl+K)"
      >
        <Search size={13} strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate text-left">{context ? `${context}` : "Search commands"}</span>
        <kbd className="font-sans text-[11.5px] text-faint">Ctrl K</kbd>
      </button>

      <div className="flex-1" />
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importFromFile(f);
          e.target.value = "";
        }}
      />
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
    </header>
  );
}
