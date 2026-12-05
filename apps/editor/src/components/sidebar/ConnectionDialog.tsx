import { useEffect, useRef, useState } from "react";
import type { SupportedLanguage } from "@polymuse/core";
import { connectService, newServiceDefinition, services, type ConnectionMode } from "../../lib/runtime";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { useWorkspace } from "../../stores/workspace";

const field =
  "mt-1 h-[28px] w-full rounded-sm border border-border-strong bg-[#313131] px-2 text-[13px] text-bright placeholder:text-faint outline-none focus:border-accent";
const label = "block text-[12.5px] text-text";

export function ConnectionDialog() {
  const open = useUi((s) => s.connectDialog);
  const close = () => useUi.getState().setConnectDialog(false);
  const upsert = useWorkspace((s) => s.upsertService);
  const [name, setName] = useState("Python Analytics");
  const [endpoint, setEndpoint] = useState("http://localhost:8101/mcp");
  const [language, setLanguage] = useState<SupportedLanguage>("python");
  const [mode, setMode] = useState<ConnectionMode>("host");
  const [authName, setAuthName] = useState("Authorization");
  const [authValue, setAuthValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setError(null);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      new URL(endpoint);
    } catch {
      return setError("Enter a full URL, e.g. http://localhost:8101/mcp");
    }
    setBusy(true);
    const def = newServiceDefinition({ name: name.trim() || "Service", endpoint: endpoint.trim(), language, mode, authHeader: authValue ? { name: authName, value: authValue } : undefined });
    await connectService(def);
    setBusy(false);
    const st = services.getStatus(def.id);
    if (st.state === "failed") {
      setError(st.message ?? "Connection failed");
      services.remove(def.id);
      return;
    }
    upsert(def);
    useRuntime.getState().notify(`${def.name}: ${st.functionCount ?? 0} functions discovered`, "success");
    setAuthValue("");
    close();
  };

  return (
    <dialog
      ref={dialog}
      className="m-auto mt-[12vh] w-[480px] max-w-[92vw] rounded-md border border-border-strong bg-[#202020] p-0 text-text shadow-[0_16px_48px_rgba(0,0,0,0.55)] backdrop:bg-black/50"
      onClose={close}
      aria-labelledby="connect-title"
    >
      {open && (
        <form onSubmit={(e) => void submit(e)} className="p-5">
          <h2 id="connect-title" className="text-[15px] font-semibold text-bright">
            Connect an MCP service
          </h2>
          <p className="mt-1 text-[13px] leading-[1.5] text-muted">
            Point at a Graftcode Gateway's MCP endpoint. Polymuse runs <span className="font-mono text-[12.5px]">tools/list</span> and turns every exposed function into a node. No
            per-function integration code.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className={label} htmlFor="svc-name">
                Name
              </label>
              <input id="svc-name" className={field} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>
            <div className="col-span-2">
              <label className={label} htmlFor="svc-endpoint">
                MCP endpoint
              </label>
              <input id="svc-endpoint" className={`${field} font-mono text-[12.5px]`} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} aria-describedby="svc-endpoint-help" />
              <p id="svc-endpoint-help" className="mt-1 text-[12px] text-muted">
                gg serves MCP at <span className="font-mono">/mcp</span> on its <span className="font-mono">--httpPort</span>.
              </p>
            </div>
            <div>
              <label className={label} htmlFor="svc-lang">
                Runtime
              </label>
              <select id="svc-lang" className={field} value={language} onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}>
                <option value="python">Python</option>
                <option value="typescript">TypeScript / Node.js</option>
                <option value="javascript">JavaScript</option>
                <option value="java">Java</option>
                <option value="csharp">C#</option>
                <option value="unknown">Other</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="svc-mode">
                Route
              </label>
              <select id="svc-mode" className={field} value={mode} onChange={(e) => setMode(e.target.value as ConnectionMode)}>
                <option value="host">Via execution host</option>
                <option value="direct">Direct from the editor</option>
              </select>
            </div>
            <details className="col-span-2">
              <summary className="cursor-pointer text-[12.5px] text-text">Auth header (optional)</summary>
              <div className="mt-2 grid grid-cols-[140px_1fr] gap-2">
                <label className="sr-only" htmlFor="svc-auth-name">
                  Header name
                </label>
                <input id="svc-auth-name" className={`${field} mt-0 font-mono text-[12.5px]`} value={authName} onChange={(e) => setAuthName(e.target.value)} />
                <label className="sr-only" htmlFor="svc-auth-value">
                  Header value
                </label>
                <input
                  id="svc-auth-value"
                  className={`${field} mt-0 font-mono text-[12.5px]`}
                  type="password"
                  placeholder="Stored locally, never exported"
                  value={authValue}
                  onChange={(e) => setAuthValue(e.target.value)}
                />
              </div>
            </details>
          </div>
          {error && (
            <div className="mt-3 rounded-sm border border-error/50 bg-error/10 px-2.5 py-2 text-[12.5px] text-error" role="alert">
              {error}
            </div>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="h-[28px] rounded-sm px-3 text-[13px] text-text hover:bg-hover" onClick={close}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="h-[28px] rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover disabled:opacity-50">
              {busy ? "Connecting…" : "Connect & discover"}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
