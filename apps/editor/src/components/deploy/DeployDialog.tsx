import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Rocket, Settings2, X } from "lucide-react";
import { desktop, isDesktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { askMuse } from "../../stores/muse";
import { useDeploy } from "../../stores/deploy";
import { useUi } from "../../stores/ui";
import { DeploySettings } from "./DeploySettings";

const STEP_RANK: Record<string, number> = {
  idle: 0,
  packing: 0,
  uploading: 0,
  queued: 1,
  building: 1,
  packaging: 1,
  starting: 2,
  routing: 2,
  verifying: 2,
  live: 3,
  failed: -1,
  stopped: -1
};

const FIXABLE = new Set(["tsc_error", "module_build_failed", "app_build_failed", "npm_install_failed", "app_start_failed", "health_timeout"]);

const STEPS = ["Packing", "Building", "Starting", "Live"];

/**
 * Deploy: pick what to deploy, watch it build, then get the URL. One dialog, no logs unless
 * something fails.
 */
export function DeployDialog() {
  const dialogOpen = useDeploy((s) => s.dialog);
  const settings = useDeploy((s) => s.settings);
  const targets = useDeploy((s) => s.targets);
  const events = useDeploy((s) => s.events);
  const phase = useDeploy((s) => s.phase);
  const url = useDeploy((s) => s.url);
  const error = useDeploy((s) => s.error);
  const busy = useDeploy((s) => s.busy);
  const close = useDeploy((s) => s.close);
  const start = useDeploy((s) => s.start);
  const choose = useDeploy((s) => s.choose);
  const setName = useDeploy((s) => s.setName);
  const setSettingsOpen = useDeploy((s) => s.setSettingsOpen);
  const showSide = useUi((s) => s.showSide);

  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const [details, setDetails] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (dialogOpen && !d.open) {
      setCopied(false);
      setDetails(false);
      d.showModal();
    } else if (!dialogOpen && d.open) d.close();
  }, [dialogOpen]);

  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    setElapsed(0);
    const t = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const configured = Boolean(settings?.url && settings.hasToken);
  const rank = STEP_RANK[phase] ?? 0;
  const failed = phase === "failed";
  const live = phase === "live";
  const latest = events[events.length - 1];
  const target = dialogOpen?.target;

  const apps = targets.filter((t) => t.kind === "app");
  const workflows = targets.filter((t) => t.kind === "workflow");
  const options = useMemo(() => [...apps, ...workflows], [apps, workflows]);

  if (!isDesktop) return null;

  return (
    <>
      <dialog
        ref={ref}
        className="m-auto w-[480px] max-w-[92vw] rounded-md border border-border-strong bg-elevated p-0 text-text shadow-[0_16px_48px_rgba(0,0,0,0.55)] backdrop:bg-black/50"
        onClose={() => !busy && close()}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        aria-labelledby="deploy-title"
      >
        {dialogOpen && (
          <div className="flex items-center gap-2 border-b border-border px-5 py-3">
            <Rocket size={15} strokeWidth={1.9} className="text-accent" />
            <h2 id="deploy-title" className="flex-1 text-[14px] font-semibold text-bright">
              Deploy
            </h2>
            <button className="flex h-[24px] w-[24px] items-center justify-center rounded-sm text-muted hover:bg-hover hover:text-bright disabled:opacity-40" onClick={close} disabled={busy} aria-label="Close">
              <X size={14} />
            </button>
          </div>
        )}

        <div className="px-5 py-4">
          {!configured ? (
            <div>
              <p className="text-[13px] leading-[1.55] text-text">Connect a deploy server first. Polymuse uploads your app to it and it stays online there.</p>
              <p className="mt-2 text-[12.5px] leading-[1.55] text-muted">
                Start one with <code className="rounded bg-slate px-1 py-0.5 font-mono text-[12px]">docker compose up -d deploy</code>, then paste its URL and token.
              </p>
              <button className="mt-4 flex h-[30px] items-center gap-1.5 rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover" onClick={() => setSettingsOpen(true)}>
                <Settings2 size={13} strokeWidth={2} /> Set up deploy server
              </button>
            </div>
          ) : live ? (
            <div>
              <p className="flex items-center gap-2 text-[13px] text-bright">
                <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-success/20 text-success">
                  <Check size={12} strokeWidth={3} />
                </span>
                {target?.kind === "workflow" ? "Workflow is live" : "App is live"}
              </p>
              <div className="mt-3 flex items-center gap-2 rounded-sm border border-border bg-slate px-2.5 py-2">
                <a href={url ?? "#"} className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-accent hover:underline" onClick={(e) => (e.preventDefault(), url && void desktop?.app.openExternal(url))}>
                  {url}
                </a>
                <button
                  className="flex h-[22px] items-center gap-1 rounded-sm px-1.5 text-[12px] text-muted hover:bg-hover hover:text-bright"
                  onClick={() => {
                    void navigator.clipboard.writeText(url ?? "");
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
                </button>
                <button className="flex h-[22px] items-center gap-1 rounded-sm px-1.5 text-[12px] text-muted hover:bg-hover hover:text-bright" onClick={() => url && void desktop?.app.openExternal(url)}>
                  <ExternalLink size={12} /> Open
                </button>
              </div>
              <p className="mt-2 text-[12px] text-muted">Anyone with this link can use it while the server runs.</p>
            </div>
          ) : (
            <div>
              <div className="flex gap-2">
                <label className="min-w-0 flex-1">
                  <span className="mb-1 block text-[12px] text-muted">What to deploy</span>
                  <select
                    className="h-[28px] w-full rounded-sm border border-border-strong bg-input px-2 text-[13px] text-bright outline-none focus:border-accent disabled:opacity-60"
                    value={target ? `${target.kind}:${target.name}` : ""}
                    disabled={busy}
                    onChange={(e) => {
                      const [kind, ...rest] = e.target.value.split(":");
                      choose({ kind: kind as "app" | "workflow", name: rest.join(":") });
                    }}
                  >
                    {apps.length > 0 && (
                      <optgroup label="Apps">
                        {apps.map((a) => (
                          <option key={`app:${a.name}`} value={`app:${a.name}`}>
                            {a.name}
                            {a.detail ? ` · ${a.detail}` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {workflows.length > 0 && (
                      <optgroup label="Workflows">
                        {workflows.map((w) => (
                          <option key={`workflow:${w.name}`} value={`workflow:${w.name}`}>
                            {w.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {options.length === 0 && <option value="">Nothing to deploy yet</option>}
                  </select>
                </label>
                <label className="w-[170px] shrink-0">
                  <span className="mb-1 block text-[12px] text-muted">Address</span>
                  <div className="flex items-center rounded-sm border border-border-strong bg-input focus-within:border-accent">
                    <input
                      className="h-[26px] min-w-0 flex-1 bg-transparent px-2 font-mono text-[12.5px] text-bright outline-none disabled:opacity-60"
                      value={dialogOpen?.name ?? ""}
                      disabled={busy}
                      onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
                      spellCheck={false}
                      aria-label="Subdomain"
                    />
                  </div>
                </label>
              </div>

              <ol className="mt-4 space-y-1.5" aria-live="polite">
                {STEPS.map((label, i) => {
                  const state = failed && i >= Math.max(rank, 0) ? "todo" : i < rank || live ? "done" : i === rank ? "active" : "todo";
                  return (
                    <li key={label} className="flex items-center gap-2 text-[13px]">
                      <span className="flex h-[16px] w-[16px] items-center justify-center">
                        {state === "done" ? (
                          <Check size={12} strokeWidth={3} className="text-success" />
                        ) : state === "active" && busy ? (
                          <Loader2 size={12} className="animate-spin text-accent" />
                        ) : (
                          <span className={cx("h-[5px] w-[5px] rounded-full", state === "active" ? "bg-accent" : "bg-faint")} />
                        )}
                      </span>
                      <span className={cx(state === "todo" ? "text-faint" : state === "active" ? "text-bright" : "text-text")}>{label}</span>
                      {i === rank && latest && !live && !failed && <span className="min-w-0 truncate text-[12px] text-muted">{latest.message}</span>}
                    </li>
                  );
                })}
              </ol>

              {error && (
                <div className="mt-4 rounded-sm border border-error/40 bg-error/5 px-3 py-2.5">
                  <p className="text-[13px] leading-[1.5] text-text">{error.message}</p>
                  {error.file && <p className="mt-1 font-mono text-[12px] text-muted">{error.file}{error.line ? `:${error.line}` : ""}</p>}
                  <div className="mt-2 flex gap-3 text-[12px]">
                    {error.log && (
                      <button className="text-muted hover:text-bright" onClick={() => setDetails(!details)}>
                        {details ? "Hide details" : "Details"}
                      </button>
                    )}
                    {FIXABLE.has(error.code) && (
                      <button
                        className="text-accent hover:underline"
                        onClick={() => {
                          close();
                          showSide("muse");
                          void askMuse(
                            `The deployment failed while building ${target?.name}: ${error.message}${error.file ? ` (${error.file}${error.line ? `:${error.line}` : ""})` : ""}. Read the code, fix the cause, and tell me what changed.`
                          );
                        }}
                      >
                        Ask Muse to fix it
                      </button>
                    )}
                  </div>
                  {details && error.log && (
                    <pre className="mt-2 max-h-[160px] overflow-auto whitespace-pre-wrap rounded-sm bg-obsidian p-2 font-mono text-[11.5px] leading-[1.5] text-muted">{error.log}</pre>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {configured && (
          <div className="flex items-center gap-2 border-t border-border px-5 py-3">
            <span className="flex-1 text-[12px] text-muted">{busy ? `Building… ${elapsed}s` : live ? "" : failed ? "" : "Uploads source; the server builds it."}</span>
            {live || failed ? (
              <button className="h-[30px] rounded-sm border border-border-strong px-3 text-[13px] text-text hover:bg-hover" onClick={close}>
                Done
              </button>
            ) : (
              <>
                <button className="h-[30px] rounded-sm px-3 text-[13px] text-muted hover:bg-hover hover:text-bright disabled:opacity-40" onClick={close} disabled={busy}>
                  Cancel
                </button>
                <button
                  className="flex h-[30px] items-center gap-1.5 rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover disabled:opacity-60"
                  onClick={() => void start()}
                  disabled={busy || !target}
                >
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} strokeWidth={2} />}
                  {busy ? "Deploying" : failed ? "Try again" : "Deploy"}
                </button>
              </>
            )}
          </div>
        )}
      </dialog>
      <DeploySettings />
    </>
  );
}
