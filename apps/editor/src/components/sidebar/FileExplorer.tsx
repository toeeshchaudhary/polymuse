import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  File,
  FileCode2,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  Pencil,
  RefreshCw,
  SquareTerminal,
  Trash2,
  Workflow
} from "lucide-react";
import type { FileNode, GatewayState, ModuleManifest } from "@polymuse/ide-protocol";
import { desktop } from "../../lib/desktop";
import { disposeModel, openFileTab, renameModel } from "../../lib/monaco-models";
import { openWorkflowFile, refreshTree } from "../../lib/project-actions";
import { cx } from "../../lib/ui";
import { useEditor } from "../../stores/editor";
import { useProject } from "../../stores/project";
import { useRuntime } from "../../stores/runtime";
import { Menu, type MenuEntry } from "../shell/Menu";
import { GatewayDot } from "./GatewaysView";
import { SideHeader, SideIconButton } from "./SideHeader";

const I = { size: 15, strokeWidth: 1.75 };
const isWorkflow = (p: string) => p.endsWith(".polymuse.json");

type Edit = { kind: "file" | "dir"; parent: string } | { kind: "rename"; path: string };

function storageKey(root: string) {
  return `polymuse.expanded:${root}`;
}

export function FileExplorer() {
  const project = useProject((s) => s.project);
  const tree = useProject((s) => s.tree);
  const gateways = useProject((s) => s.gateways);
  const active = useEditor((s) => s.active);
  const workflowPath = useEditor((s) => s.workflowPath);
  const notify = useRuntime((s) => s.notify);
  const root = project?.root ?? "";
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);

  useEffect(() => {
    if (!root) return;
    const saved = localStorage.getItem(storageKey(root));
    setExpanded(new Set(saved ? (JSON.parse(saved) as string[]) : ["modules", "workflows", ...(project?.manifest.modules.map((m) => m.dir) ?? [])]));
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps

  const persist = (next: Set<string>) => {
    setExpanded(next);
    if (root) localStorage.setItem(storageKey(root), JSON.stringify([...next]));
  };
  const toggle = (p: string, force?: boolean) => {
    const next = new Set(expanded);
    if (force ?? !next.has(p)) next.add(p);
    else next.delete(p);
    persist(next);
  };

  const modulesByDir = useMemo(() => new Map((project?.manifest.modules ?? []).map((m) => [m.dir, m])), [project]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) notify(ok, "success");
      refreshTree();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), "error");
    }
  };

  const openPath = (n: FileNode, pin: boolean) => {
    setSelected(n.path);
    if (n.type === "dir") return toggle(n.path);
    if (isWorkflow(n.path)) return void openWorkflowFile(n.path);
    void openFileTab(n.path, { preview: !pin });
  };

  const commitEdit = async (value: string) => {
    const e = edit;
    setEdit(null);
    const name = value.trim();
    if (!e || !name || !desktop) return;
    if (/[\\/:*?"<>|]/.test(name) && !name.includes("/")) return notify("That name has characters files can't use", "error");
    if (e.kind === "rename") {
      const parent = e.path.includes("/") ? e.path.slice(0, e.path.lastIndexOf("/")) : "";
      const to = parent ? `${parent}/${name}` : name;
      if (to === e.path) return;
      await run(async () => {
        await desktop!.fs.rename(e.path, to);
        renameModel(e.path, to);
        useEditor.getState().rename(e.path, to);
      });
      return;
    }
    const path = e.parent ? `${e.parent}/${name}` : name;
    if (e.parent) toggle(e.parent, true);
    if (e.kind === "dir") await run(() => desktop!.fs.createDir(path));
    else
      await run(async () => {
        await desktop!.fs.createFile(path, "");
        await openFileTab(path);
      });
  };

  const contextMenu = (ev: React.MouseEvent, n: FileNode | null) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (n) setSelected(n.path);
    const dir = n ? (n.type === "dir" ? n.path : n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : "") : "";
    const entries: MenuEntry[] = [
      { label: "New file…", icon: <FilePlus2 {...I} />, onSelect: () => setEdit({ kind: "file", parent: dir }) },
      { label: "New folder…", icon: <FolderPlus {...I} />, onSelect: () => setEdit({ kind: "dir", parent: dir }) }
    ];
    if (n) {
      entries.push(
        "separator",
        { label: "Rename…", icon: <Pencil {...I} />, hint: "F2", onSelect: () => setEdit({ kind: "rename", path: n.path }) },
        { label: "Reveal in file manager", icon: <FolderOpen {...I} />, onSelect: () => void desktop?.fs.reveal(n.path) },
        "separator",
        {
          label: "Move to trash",
          icon: <Trash2 {...I} />,
          danger: true,
          hint: "Del",
          onSelect: () =>
            void run(async () => {
              await desktop!.fs.remove(n.path);
              for (const t of useEditor.getState().tabs) {
                if (t.path === n.path || t.path.startsWith(n.path + "/")) {
                  useEditor.getState().close(t.path);
                  disposeModel(t.path);
                }
              }
            }, `Moved ${n.name} to the trash`)
        }
      );
    }
    setMenu({ x: ev.clientX, y: ev.clientY, entries });
  };

  if (!project) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col" onContextMenu={(e) => contextMenu(e, null)}>
      <SideHeader title="Explorer">
        <SideIconButton label="New file" onClick={() => setEdit({ kind: "file", parent: selectedDir(selected, tree) })}>
          <FilePlus2 {...I} />
        </SideIconButton>
        <SideIconButton label="New folder" onClick={() => setEdit({ kind: "dir", parent: selectedDir(selected, tree) })}>
          <FolderPlus {...I} />
        </SideIconButton>
        <SideIconButton label="Refresh" onClick={refreshTree}>
          <RefreshCw {...I} />
        </SideIconButton>
        <SideIconButton label="Collapse folders" onClick={() => persist(new Set())}>
          <ChevronsDownUp {...I} />
        </SideIconButton>
      </SideHeader>
      <div className="px-3 pb-1 text-[11px] font-semibold text-muted" title={project.root}>
        {project.manifest.name}
      </div>
      <div
        role="tree"
        aria-label="Project files"
        className="min-h-0 flex-1 overflow-y-auto pb-6"
        tabIndex={0}
        onKeyDown={(e) => {
          if (!selected) return;
          if (e.key === "F2") setEdit({ kind: "rename", path: selected });
          if (e.key === "Delete") {
            const n = findNode(tree, selected);
            if (n) contextMenu({ preventDefault() {}, stopPropagation() {}, clientX: 120, clientY: 200 } as never, n);
          }
        }}
      >
        {edit && edit.kind !== "rename" && edit.parent === "" && <EditRow depth={0} kind={edit.kind} onDone={commitEdit} />}
        {tree.map((n) => (
          <Row
            key={n.path}
            node={n}
            depth={0}
            expanded={expanded}
            selected={selected}
            activePath={active}
            workflowPath={workflowPath}
            modules={modulesByDir}
            gateways={gateways}
            edit={edit}
            onOpen={openPath}
            onContext={contextMenu}
            onEditDone={commitEdit}
          />
        ))}
        {tree.length === 0 && <p className="px-4 py-3 text-[12.5px] text-muted">This folder is empty. Create a module from the Services view.</p>}
      </div>
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

function findNode(nodes: FileNode[], path: string): FileNode | undefined {
  for (const n of nodes) {
    if (n.path === path) return n;
    if (n.children) {
      const hit = findNode(n.children, path);
      if (hit) return hit;
    }
  }
  return undefined;
}

function selectedDir(selected: string | null, tree: FileNode[]): string {
  if (!selected) return "";
  const n = findNode(tree, selected);
  if (!n) return "";
  return n.type === "dir" ? n.path : n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : "";
}

function Row(props: {
  node: FileNode;
  depth: number;
  expanded: Set<string>;
  selected: string | null;
  activePath: string;
  workflowPath: string | null;
  modules: Map<string, ModuleManifest>;
  gateways: Record<string, GatewayState>;
  edit: Edit | null;
  onOpen: (n: FileNode, pin: boolean) => void;
  onContext: (e: React.MouseEvent, n: FileNode) => void;
  onEditDone: (v: string) => void;
}) {
  const { node: n, depth, expanded, edit } = props;
  const open = n.type === "dir" && expanded.has(n.path);
  const mod = n.type === "dir" ? props.modules.get(n.path) : undefined;
  const gw = mod ? props.gateways[mod.name] : undefined;
  const renaming = edit?.kind === "rename" && edit.path === n.path;
  const isActive = props.activePath === n.path;

  return (
    <>
      {renaming ? (
        <EditRow depth={depth} kind={n.type} initial={n.name} onDone={props.onEditDone} />
      ) : (
        <div
          role="treeitem"
          aria-expanded={n.type === "dir" ? open : undefined}
          aria-selected={props.selected === n.path}
          className={cx(
            "flex h-[22px] cursor-pointer items-center gap-1 pr-2 text-[13px]",
            props.selected === n.path ? "bg-selected text-bright" : isActive ? "bg-hover text-bright" : "text-text hover:bg-hover"
          )}
          style={{ paddingLeft: 8 + depth * 12 }}
          onClick={() => props.onOpen(n, false)}
          onDoubleClick={() => props.onOpen(n, true)}
          onContextMenu={(e) => props.onContext(e, n)}
          title={n.path}
        >
          <span className="flex w-4 shrink-0 justify-center text-muted">
            {n.type === "dir" ? open ? <ChevronDown size={14} strokeWidth={1.75} /> : <ChevronRight size={14} strokeWidth={1.75} /> : null}
          </span>
          <FileIcon node={n} />
          <span className="min-w-0 flex-1 truncate">{n.name}</span>
          {mod && gw && <GatewayDot state={gw} />}
        </div>
      )}
      {open && (
        <>
          {edit && edit.kind !== "rename" && edit.parent === n.path && <EditRow depth={depth + 1} kind={edit.kind} onDone={props.onEditDone} />}
          {n.children?.map((c) => <Row key={c.path} {...props} node={c} depth={depth + 1} />)}
        </>
      )}
    </>
  );
}

function FileIcon({ node }: { node: FileNode }) {
  const cls = "shrink-0";
  if (node.type === "dir") return null;
  if (isWorkflow(node.path)) return <Workflow size={14} strokeWidth={1.75} className={cx(cls, "text-accent-text")} />;
  if (/\.(py|ts|js|java|cs|php|rb)$/.test(node.name)) return <FileCode2 size={14} strokeWidth={1.75} className={cx(cls, "text-muted")} />;
  if (/\.(sh|ps1)$/.test(node.name)) return <SquareTerminal size={14} strokeWidth={1.75} className={cx(cls, "text-muted")} />;
  return <File size={14} strokeWidth={1.75} className={cx(cls, "text-faint")} />;
}

function EditRow({ depth, kind, initial = "", onDone }: { depth: number; kind: "file" | "dir"; initial?: string; onDone: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = initial.lastIndexOf(".");
    el.setSelectionRange(0, kind === "file" && dot > 0 ? dot : initial.length);
  }, [initial, kind]);
  const finish = (v: string) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <div className="flex h-[22px] items-center gap-1 pr-2" style={{ paddingLeft: 8 + depth * 12 + 16 }}>
      {kind === "dir" ? <FolderPlus size={14} strokeWidth={1.75} className="text-muted" /> : <FilePlus2 size={14} strokeWidth={1.75} className="text-muted" />}
      <input
        ref={ref}
        defaultValue={initial}
        aria-label={kind === "dir" ? "Folder name" : "File name"}
        className="h-[20px] min-w-0 flex-1 border border-accent bg-obsidian px-1 text-[13px] text-bright outline-none"
        onKeyDown={(e) => {
          if (e.key === "Enter") finish((e.target as HTMLInputElement).value);
          if (e.key === "Escape") finish("");
        }}
        onBlur={(e) => finish(e.target.value)}
      />
    </div>
  );
}
