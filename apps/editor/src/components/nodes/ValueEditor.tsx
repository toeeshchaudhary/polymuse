import { useEffect, useState } from "react";
import type { TypeDescriptor, WorkflowValue } from "@polymuse/core";
import { cx } from "../../lib/ui";

interface Props {
  type: TypeDescriptor;
  value: WorkflowValue | undefined;
  onChange: (v: WorkflowValue | undefined) => void;
  onFocus?: () => void;
  compact?: boolean;
  placeholder?: string;
  multiline?: boolean;
  /** Fixed choices: shown as a picker. */
  options?: string[];
}

const base =
  "w-full rounded-sm border border-border-strong bg-input px-2 py-1 font-mono text-[12.5px] text-bright placeholder:text-faint focus:border-accent focus:outline-none";

/** Literal editor driven by the parameter's TypeDescriptor. */
export function ValueEditor({ type, value, onChange, onFocus, compact, placeholder, multiline, options }: Props) {
  if (options?.length) {
    const cur = value === undefined || value === null ? "" : String(value);
    return (
      <select className={cx(base, "nodrag")} value={cur} onFocus={onFocus} onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}>
        {!options.includes(cur) && <option value={cur}>{cur || "(choose)"}</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (type.type === "boolean") {
    return (
      <label className="flex items-center gap-2 font-mono text-[12.5px]">
        <input type="checkbox" className="accent-accent" checked={value === true} onFocus={onFocus} onChange={(e) => onChange(e.target.checked)} />
        {String(value === true)}
      </label>
    );
  }
  if (type.type === "number" || type.type === "integer") {
    return <NumberField value={value} integer={type.type === "integer"} onChange={onChange} onFocus={onFocus} placeholder={placeholder} />;
  }
  if (type.type === "string") {
    return multiline || (typeof value === "string" && value.includes("\n")) ? (
      <textarea
        className={cx(base, "nodrag nowheel resize-y", compact ? "h-16" : "h-28")}
        value={typeof value === "string" ? value : ""}
        placeholder={placeholder}
        onFocus={onFocus}
        onChange={(e) => onChange(e.target.value)}
      />
    ) : (
      <input
        className={cx(base, "nodrag")}
        value={typeof value === "string" ? value : ""}
        placeholder={placeholder}
        onFocus={onFocus}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return <JsonField value={value} onChange={onChange} onFocus={onFocus} compact={compact} placeholder={placeholder} numeric={type.type === "array" && (type.items?.type === "number" || type.items?.type === "integer")} />;
}

function NumberField({ value, integer, onChange, onFocus, placeholder }: { value: WorkflowValue | undefined; integer: boolean; onChange: Props["onChange"]; onFocus?: () => void; placeholder?: string }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => {
    if (value === undefined ? text !== "" : Number(text) !== value) setText(value === undefined ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const invalid = text !== "" && (Number.isNaN(Number(text)) || (integer && !Number.isInteger(Number(text))));
  return (
    <input
      className={cx(base, "nodrag", invalid && "border-error")}
      inputMode="decimal"
      value={text}
      placeholder={placeholder ?? (integer ? "integer" : "number")}
      onFocus={onFocus}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim();
        if (t === "") onChange(undefined);
        else if (!Number.isNaN(Number(t))) onChange(Number(t));
      }}
    />
  );
}

function JsonField({ value, onChange, onFocus, compact, placeholder, numeric }: { value: WorkflowValue | undefined; onChange: Props["onChange"]; onFocus?: () => void; compact?: boolean; placeholder?: string; numeric?: boolean }) {
  const show = (v: WorkflowValue | undefined) => (v === undefined ? "" : numeric && Array.isArray(v) && v.length > 6 ? JSON.stringify(v) : JSON.stringify(v, null, compact ? 0 : 2));
  const [text, setText] = useState(show(value));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    try {
      if (JSON.stringify(JSON.parse(text || "null")) === JSON.stringify(value ?? null)) return;
    } catch {
      /* user is mid-edit */
      return;
    }
    setText(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div>
      <textarea
        className={cx(base, "nodrag nowheel resize-y leading-snug", compact ? "h-16" : "h-28", error && "border-error")}
        value={text}
        spellCheck={false}
        placeholder={placeholder ?? (numeric ? "[1200, 1450, 980] or 1200, 1450, 980" : "JSON value")}
        onFocus={onFocus}
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          if (!t.trim()) {
            setError(null);
            onChange(undefined);
            return;
          }
          try {
            onChange(JSON.parse(t) as WorkflowValue);
            setError(null);
          } catch {
            // Friendly form for number arrays: "1, 2, 3"
            if (numeric && /^[\d\s.,eE+-]+$/.test(t)) {
              const nums = t.split(/[\s,]+/).filter(Boolean).map(Number);
              if (nums.every((n) => !Number.isNaN(n))) {
                setError(null);
                onChange(nums);
                return;
              }
            }
            setError("Invalid JSON");
          }
        }}
      />
      {error && <div className="mt-0.5 text-[12px] text-error" role="alert">{error}</div>}
    </div>
  );
}
