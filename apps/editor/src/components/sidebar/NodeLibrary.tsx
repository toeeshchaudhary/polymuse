import { useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { ChevronRight } from "lucide-react";
import { formatType, type FunctionDefinition } from "@polymuse/core";
import { NATIVE_SERVICE_ID } from "@polymuse/integrations";
import { functions, services } from "../../lib/runtime";
import { LANG_COLOR, LANG_LABEL } from "../../lib/ui";
import { useRuntime } from "../../stores/runtime";
import { useWorkspace } from "../../stores/workspace";
import { DRAG_MIME } from "../canvas/WorkflowCanvas";
import { SideHeader } from "./SideHeader";

interface Group {
  key: string;
  title: string;
  color: string;
  items: FunctionDefinition[];
}

export function NodeLibrary() {
  const fnTick = useRuntime((s) => s.fnTick);
  const svcTick = useRuntime((s) => s.svcTick);
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const rf = useReactFlow();
  const addNode = useWorkspace((s) => s.addNode);

  const groups = useMemo<Group[]>(() => {
    const all = functions.list();
    const needle = q.trim().toLowerCase();
    const match = (f: FunctionDefinition) =>
      !needle || `${f.displayName} ${f.remoteName} ${f.description ?? ""}`.toLowerCase().includes(needle);
    const out: Group[] = [];
    const remote = new Map<string, FunctionDefinition[]>();
    for (const f of all) if (f.serviceId !== NATIVE_SERVICE_ID && match(f)) remote.set(f.serviceId, [...(remote.get(f.serviceId) ?? []), f]);
    for (const [sid, items] of remote) {
      const s = services.get(sid);
      out.push({
        key: sid,
        title: `${s?.name ?? sid}`,
        color: LANG_COLOR[items[0].language],
        items: items.sort((a, b) => a.displayName.localeCompare(b.displayName))
      });
    }
    const native = all.filter((f) => f.serviceId === NATIVE_SERVICE_ID && match(f));
    // Built-in blocks: by category (Triggers, Data, …); uncategorised ones by role.
    const ROLE_TITLE: Record<string, string> = { input: "Input", utility: "Utility", output: "Output", function: "Utility" };
    const groupOf = (f: FunctionDefinition) => f.category ?? ROLE_TITLE[f.role ?? "utility"] ?? "Utility";
    for (const title of ["Triggers", "Input", "Logic", "Data", "Web", "Workflows", "Utility", "Output"]) {
      const items = native.filter((f) => groupOf(f) === title);
      if (items.length) out.push({ key: `native-${title}`, title, color: LANG_COLOR.native, items });
    }
    const known = new Set(["Triggers", "Input", "Logic", "Data", "Web", "Workflows", "Utility", "Output"]);
    const extra = native.filter((f) => !known.has(groupOf(f)));
    if (extra.length) out.push({ key: "native-other", title: "Other", color: LANG_COLOR.native, items: extra });
    return out;
  }, [q, fnTick, svcTick]);

  const addAtCenter = (f: FunctionDefinition) => {
    const el = document.querySelector(".react-flow");
    const r = el?.getBoundingClientRect();
    const p = rf.screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 800) / 2, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 });
    addNode(f.id, { x: p.x - 115 + Math.random() * 40, y: p.y - 40 + Math.random() * 40 });
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <SideHeader title="Functions" />
      <div className="px-3 pb-2">
        <input
          className="h-[26px] w-full rounded-sm border border-border-strong bg-input px-2 text-[13px] text-bright placeholder:text-muted focus:border-accent focus:outline-none"
          placeholder="Search functions"
          aria-label="Search functions"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {groups.length === 0 && (
          <p className="px-4 py-2 text-[12.5px] leading-[1.45] text-muted">
            {q ? "No functions match." : "No functions yet. Start a module's Gateway or connect an MCP service."}
          </p>
        )}
        {groups.map((g) => (
          <div key={g.key}>
            <button
              className="flex h-[22px] w-full items-center gap-1 pl-1.5 pr-3 text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-text hover:bg-hover"
              aria-expanded={!collapsed[g.key]}
              onClick={() => setCollapsed((c) => ({ ...c, [g.key]: !c[g.key] }))}
            >
              <ChevronRight size={14} strokeWidth={1.75} className={collapsed[g.key] ? "transition-transform" : "rotate-90 transition-transform"} />
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: g.color }} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{g.title}</span>
              <span className="font-normal text-muted tabular">{g.items.length}</span>
            </button>
            {!collapsed[g.key] && (
              <ul>
                {g.items.map((f) => (
                  <li key={f.id}>
                    <button
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_MIME, f.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={(e) => e.detail === 0 && addAtCenter(f)}
                      onDoubleClick={() => addAtCenter(f)}
                      title={`${f.description ?? f.displayName}

(${f.parameters.map((p) => `${p.name}: ${formatType(p.type)}`).join(", ")}) → ${formatType(f.output)}

Drag onto the canvas, double-click, or press Enter to add.`}
                      className="group flex h-[24px] w-full cursor-grab items-center gap-2 pl-[38px] pr-3 text-left hover:bg-hover active:cursor-grabbing"
                    >
                      <span className="min-w-0 flex-1 truncate text-[13px] text-text">{f.displayName}</span>
                      {f.invocation !== "local" && (
                        <span className="hidden shrink-0 text-[11.5px] text-muted group-hover:inline group-focus-visible:inline">
                          {LANG_LABEL[f.language]} · {f.invocation === "graft" ? "Graft" : "MCP"}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
