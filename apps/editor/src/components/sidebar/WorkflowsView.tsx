import { Plus, Workflow } from "lucide-react";
import { newWorkflowFile, openWorkflowFile } from "../../lib/project-actions";
import { cx } from "../../lib/ui";
import { useEditor } from "../../stores/editor";
import { useProject } from "../../stores/project";
import { useWorkspace } from "../../stores/workspace";
import { SideHeader, SideIconButton } from "./SideHeader";

export function WorkflowsView() {
  const tree = useProject((s) => s.tree);
  const current = useEditor((s) => s.workflowPath);
  const nodeCount = useWorkspace((s) => s.nodes.length);
  const files = (tree.find((n) => n.type === "dir" && n.name === "workflows")?.children ?? []).filter((n) => n.type === "file" && n.name.endsWith(".json"));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SideHeader title="Workflows">
        <SideIconButton label="New workflow" onClick={() => void newWorkflowFile()}>
          <Plus size={15} strokeWidth={1.75} />
        </SideIconButton>
      </SideHeader>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {files.map((f) => (
          <li key={f.path}>
            <button
              className={cx("flex h-[26px] w-full items-center gap-2 px-4 text-left text-[13px]", f.path === current ? "bg-selected text-bright" : "text-text hover:bg-hover")}
              onClick={() => void openWorkflowFile(f.path)}
              aria-current={f.path === current ? "page" : undefined}
            >
              <Workflow size={14} strokeWidth={1.75} className="shrink-0 text-accent-text" />
              <span className="min-w-0 flex-1 truncate">{f.name.replace(/\.polymuse\.json$|\.json$/, "")}</span>
              {f.path === current && <span className="text-[12px] text-text tabular">{nodeCount} {nodeCount === 1 ? "node" : "nodes"}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="px-3 pb-3">
        <button
          className="flex h-[26px] w-full items-center justify-center gap-1.5 rounded-sm bg-[#313131] text-[13px] text-text hover:bg-[#3c3c3c]"
          onClick={() => void newWorkflowFile()}
        >
          <Plus size={14} strokeWidth={1.75} /> New workflow
        </button>
        <p className="mt-2 text-[12px] leading-[1.45] text-muted">Workflows are JSON files in this project&apos;s workflows/ folder. Commit them with your code.</p>
      </div>
    </div>
  );
}
