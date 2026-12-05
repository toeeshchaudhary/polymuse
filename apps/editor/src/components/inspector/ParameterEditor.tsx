import { CornerDownRight } from "lucide-react";
import { formatType, type FunctionParameter } from "@polymuse/core";
import { functions } from "../../lib/runtime";
import { useWorkspace, type PMNode } from "../../stores/workspace";
import { ValueEditor } from "../nodes/ValueEditor";

/** One parameter row: shows where its value comes from, edits the literal when unconnected. */
export function ParameterEditor({ node, param }: { node: PMNode; param: FunctionParameter }) {
  const edges = useWorkspace((s) => s.edges);
  const nodes = useWorkspace((s) => s.nodes);
  const setParameter = useWorkspace((s) => s.setParameter);
  const checkpoint = useWorkspace((s) => s.checkpoint);
  const selectOnly = useWorkspace((s) => s.selectOnly);
  const edge = edges.find((e) => e.target === node.id && e.targetHandle === param.name);
  const literal = node.data.parameters[param.name];
  const src = edge ? nodes.find((n) => n.id === edge.source) : undefined;
  const srcDef = src ? functions.resolve(src.data.functionId) : undefined;

  return (
    <div className="py-2">
      <div className="mb-1 flex items-baseline gap-2">
        <span className="font-mono text-[12.5px] text-bright">{param.displayName ?? param.name}</span>
        <span className="font-mono text-[11.5px] text-muted">{formatType(param.type)}</span>
        <span className="text-[11.5px] text-faint">{param.required ? "Required" : "Optional"}</span>
        {!edge && literal !== undefined && (
          <button
            className="ml-auto text-[12px] text-accent-text hover:underline"
            onClick={() => {
              checkpoint();
              setParameter(node.id, param.name, undefined);
            }}
          >
            Clear
          </button>
        )}
      </div>
      {param.description && <div className="mb-1 text-[12px] leading-snug text-muted">{param.description}</div>}
      {edge ? (
        <button
          className="flex h-[26px] w-full items-center gap-1.5 rounded-sm border border-border-strong bg-slate px-2 text-left text-[12.5px] text-text hover:border-accent"
          onClick={() => src && selectOnly(src.id)}
          title="Select the upstream node"
        >
          <CornerDownRight size={14} strokeWidth={1.75} className="shrink-0 text-accent-text" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
            {src?.data.label || srcDef?.displayName || edge.source}
            {edge.data?.propertyPath?.length ? `.${edge.data.propertyPath.join(".")}` : ""}
          </span>
          <span className="shrink-0 text-[12px] text-muted">Connected</span>
        </button>
      ) : (
        <ValueEditor
          type={param.type}
          options={param.options}
          multiline={param.multiline}
          value={literal}
          onFocus={checkpoint}
          onChange={(v) => setParameter(node.id, param.name, v)}
          placeholder={param.defaultValue !== undefined ? `default: ${JSON.stringify(param.defaultValue)}` : undefined}
        />
      )}
    </div>
  );
}
