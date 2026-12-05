import { useState } from "react";
import type { WorkflowValue } from "@polymuse/core";
import { Check, ChevronRight, Copy } from "lucide-react";
import { formatNumber } from "../../lib/ui";

/** Collapsible JSON tree for inspecting intermediate values. */
export function ResultViewer({ value, maxDepthOpen = 2 }: { value: unknown; maxDepthOpen?: number }) {
  const [copied, setCopied] = useState(false);
  if (value === undefined) return <div className="text-[12.5px] text-muted">No value</div>;
  return (
    <div className="group relative rounded-sm border border-border-strong bg-obsidian p-2">
      <button
        className="absolute right-1 top-1 flex h-[22px] w-[22px] items-center justify-center rounded-sm text-muted opacity-0 hover:bg-hover hover:text-bright focus:opacity-100 group-hover:opacity-100"
        title={copied ? "Copied" : "Copy value"}
        aria-label={copied ? "Copied" : "Copy value"}
        onClick={() => {
          void navigator.clipboard.writeText(typeof value === "string" ? value : JSON.stringify(value, null, 2));
          setCopied(true);
          setTimeout(() => setCopied(false), 1000);
        }}
      >
        {copied ? <Check size={14} strokeWidth={1.75} className="text-success" /> : <Copy size={14} strokeWidth={1.75} />}
      </button>
      <div className="max-h-72 overflow-auto font-mono text-[12px] leading-[1.55]">
        <Tree value={value as WorkflowValue} depth={0} open={maxDepthOpen} />
      </div>
    </div>
  );
}

function Leaf({ value }: { value: WorkflowValue }) {
  if (value === null) return <span className="text-muted">null</span>;
  if (typeof value === "number") return <span className="text-[#b5cea8]">{formatNumber(value)}</span>;
  if (typeof value === "boolean") return <span className="text-[#569cd6]">{String(value)}</span>;
  if (typeof value === "string") return value.includes("\n") ? <span className="whitespace-pre-wrap text-[#ce9178]">{value}</span> : <span className="text-[#ce9178]">"{value}"</span>;
  return null;
}

function Tree({ value, depth, open, name }: { value: WorkflowValue; depth: number; open: number; name?: string }) {
  const [expanded, setExpanded] = useState(depth < open);
  const isObj = value !== null && typeof value === "object";
  const key = name !== undefined ? (
      <>
        <span className="text-[#9cdcfe]">{name}</span>
        <span className="text-muted">: </span>
      </>
    ) : null;
  if (!isObj) {
    return (
      <div>
        {key}
        <Leaf value={value} />
      </div>
    );
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value);
  const short = Array.isArray(value) && value.every((v) => typeof v !== "object" || v === null) && JSON.stringify(value).length < 70;
  if (short) {
    return (
      <div>
        {key}
        <span className="text-text">[</span>
        {value.map((v, i) => (
          <span key={i}>
            <Leaf value={v} />
            {i < value.length - 1 && <span className="text-muted">, </span>}
          </span>
        ))}
        <span className="text-text">]</span>
      </div>
    );
  }
  const [o, c] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  return (
    <div>
      <button className="flex items-center text-left hover:text-bright" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        <ChevronRight size={12} strokeWidth={2} className={expanded ? "mr-0.5 rotate-90 text-muted" : "mr-0.5 text-muted"} aria-hidden />
        {key}
        <span className="text-text">{o}</span>
        {!expanded && <span className="text-muted"> {entries.length} {Array.isArray(value) ? "items" : "keys"} {c}</span>}
      </button>
      {expanded && (
        <>
          <div className="ml-3 border-l border-border pl-2">
            {entries.slice(0, 500).map(([k, v]) => (
              <Tree key={k} name={k} value={v} depth={depth + 1} open={open} />
            ))}
            {entries.length > 500 && <div className="text-muted">{entries.length - 500} more not shown</div>}
          </div>
          <div className="text-text">{c}</div>
        </>
      )}
    </div>
  );
}
