import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import type { DeployTestResult } from "@polymuse/ide-protocol";
import { desktop, isDesktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { useDeploy } from "../../stores/deploy";

const field = "h-[28px] w-full rounded-sm border border-border-strong bg-input px-2 text-[13px] text-bright placeholder:text-faint focus:border-accent focus:outline-none";

/**
 * Settings → Deploy: where the server is and the token that lets Polymuse upload to it.
 * The token never comes back from the main process; only whether one exists.
 */
export function DeploySettings() {
  const open = useDeploy((s) => s.settingsOpen);
  const setOpen = useDeploy((s) => s.setSettingsOpen);
  const settings = useDeploy((s) => s.settings);
  const load = useDeploy((s) => s.load);

  const ref = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [result, setResult] = useState<DeployTestResult | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setUrl(settings?.url ?? "");
      setToken("");
      setResult(null);
      d.showModal();
    } else if (!open && d.open) d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = async (testAfter: boolean) => {
    if (!desktop) return;
    setBusy(testAfter ? "test" : "save");
    setResult(null);
    try {
      const next = await desktop.deploy.saveSettings({ url, ...(token ? { token } : {}) });
      await load();
      if (next.url && next.hasToken) {
        setResult(await desktop.deploy.test());
        if (testAfter) await useDeploy.getState().refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  if (!isDesktop) return null;

  return (
    <dialog
      ref={ref}
      className="m-auto w-[460px] max-w-[92vw] rounded-md border border-border-strong bg-elevated p-0 text-text shadow-[0_16px_48px_rgba(0,0,0,0.55)] backdrop:bg-black/50"
      onClose={() => setOpen(false)}
      aria-labelledby="deploy-settings-title"
    >
      <div className="flex items-center gap-2 border-b border-border px-5 py-3">
        <h2 id="deploy-settings-title" className="flex-1 text-[14px] font-semibold text-bright">
          Deploy server
        </h2>
        <button className="flex h-[24px] w-[24px] items-center justify-center rounded-sm text-muted hover:bg-hover hover:text-bright" onClick={() => setOpen(false)} aria-label="Close">
          <X size={14} />
        </button>
      </div>

      <div className="px-5 py-4">
        <p className="text-[12.5px] leading-[1.55] text-muted">
          Polymuse uploads your app here and it stays online. It is your own server: one Docker container. Start it with{" "}
          <code className="rounded bg-slate px-1 py-0.5 font-mono text-[11.5px]">docker compose up -d deploy</code>; on first boot it prints the token.
        </p>

        <label className="mt-4 block">
          <span className="mb-1 block text-[12px] text-text">Server URL</span>
          <input className={field} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:8787" spellCheck={false} />
        </label>
        <label className="mt-3 block">
          <span className="mb-1 block text-[12px] text-text">
            Token{" "}
            {settings?.hasToken && !token && <span className="text-muted">· saved (…{settings.tokenHint})</span>}
          </span>
          <input className={field} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={settings?.hasToken ? "Leave blank to keep the saved token" : "Paste the token"} spellCheck={false} />
        </label>

        <div className="mt-3 min-h-[22px]" aria-live="polite">
          {busy === "test" ? (
            <p className="flex items-center gap-1.5 text-[12.5px] text-muted">
              <Loader2 size={12} className="animate-spin" /> Checking…
            </p>
          ) : result?.ok ? (
            <p className="flex items-center gap-1.5 text-[12.5px] text-success">
              <CheckCircle2 size={13} /> Connected · v{result.version} · {result.apps} deployment{result.apps === 1 ? "" : "s"}
            </p>
          ) : result?.error ? (
            <p className="flex items-start gap-1.5 text-[12.5px] leading-[1.45] text-error">
              <XCircle size={13} className="mt-[1px] shrink-0" /> {result.error}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2 border-t border-border px-5 py-3">
        <button className="h-[30px] rounded-sm px-3 text-[13px] text-muted hover:bg-hover hover:text-bright" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <div className="flex-1" />
        <button
          className={cx("h-[30px] rounded-sm border border-border-strong px-3 text-[13px] text-text hover:bg-hover disabled:opacity-50")}
          onClick={() => void save(true)}
          disabled={busy !== null || !url.trim()}
        >
          {busy === "test" ? "Saving…" : "Save and test"}
        </button>
        <button className="h-[30px] rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover disabled:opacity-60" onClick={() => void save(false)} disabled={busy !== null || !url.trim()}>
          {busy === "save" ? "Saving…" : "Save"}
        </button>
      </div>
    </dialog>
  );
}
