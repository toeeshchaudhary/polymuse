import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Play, Rocket, RotateCw, ScrollText, Square } from "lucide-react";
import { desktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { runApp, useApps } from "../../stores/apps";
import { useDeploy } from "../../stores/deploy";
import { useRuntime } from "../../stores/runtime";
import { StateGlyph } from "../sidebar/StateGlyph";

const I = { size: 14, strokeWidth: 1.75 };
const btn = "flex h-[26px] items-center gap-1.5 rounded-sm px-2 text-[12.5px] text-muted hover:bg-hover hover:text-bright disabled:opacity-40 disabled:hover:bg-transparent";

/**
 * A running full-stack app (apps/<name>/) inside the IDE: the page in a frame, its address,
 * reload / open in browser / start-stop, and the dev server's log in a drawer.
 */
export function AppPreview({ app }: { app: string }) {
  const proc = useApps((s) => s.procs[app]);
  const logs = useApps((s) => s.logs[app]);
  const base = useApps((s) => s.urls[app]) ?? proc?.url ?? null;
  const notify = useRuntime((s) => s.notify);
  const openDeploy = useDeploy((s) => s.open);
  const [path, setPath] = useState("/");
  const [frameKey, setFrameKey] = useState(0);
  const [logOpen, setLogOpen] = useState(false);
  const [busy, setBusy] = useState<"install" | "start" | null>(null);
  const [missingDeps, setMissingDeps] = useState(false);
  const logEnd = useRef<HTMLDivElement>(null);

  // Fetch the log backlog once (lines printed before this tab opened).
  useEffect(() => {
    if (!desktop || logs?.length) return;
    void desktop.apps.logs(app).then((lines) => lines.length && useApps.setState((st) => ({ logs: { ...st.logs, [app]: lines } })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app]);
  // A crash opens the log: that's where the reason is.
  useEffect(() => {
    if (proc?.status === "crashed") setLogOpen(true);
  }, [proc?.status]);
  useEffect(() => {
    if (base) {
      try {
        const u = new URL(base);
        setPath(u.pathname + u.search);
      } catch {
        /* keep */
      }
    }
  }, [base]);
  useEffect(() => {
    void logEnd.current?.scrollIntoView({ block: "end" });
  }, [logs?.length, logOpen]);

  const running = proc?.status === "running" || proc?.status === "starting";
  // While (re)starting, the port can change: only point the frame at a URL the server reported.
  const origin = proc ? proc.url : base;
  const src = running && origin ? new URL(path || "/", origin).toString() : null;

  const start = async () => {
    setBusy("start");
    setMissingDeps(false);
    try {
      await runApp(app);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // First run: packages aren't installed yet. Install, then start.
      if (/node_modules/.test(msg)) {
        setMissingDeps(true);
        setBusy(null);
        return void install();
      } else notify(msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, ""), "error");
    } finally {
      setBusy(null);
    }
  };
  const install = async () => {
    if (!desktop) return;
    setBusy("install");
    setLogOpen(true);
    const code = await desktop.apps.install(app).catch(() => 1);
    setBusy(null);
    if (code === 0) {
      setMissingDeps(false);
      void start();
    } else notify(`npm install failed in apps/${app}. The log shows why.`, "error");
  };

  const status = !proc
    ? "Not running"
    : proc.status === "running"
      ? "Running"
      : proc.status === "starting"
        ? "Starting…"
        : proc.status === "crashed"
          ? `Crashed${proc.exitCode !== null ? ` (exit ${proc.exitCode})` : ""}`
          : proc.status === "stopped"
            ? "Stopped"
            : "Exited";

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian" aria-label={`${app} preview`}>
      <div className="flex h-[38px] shrink-0 items-center gap-1.5 border-b border-border bg-panel px-2">
        <span className="flex items-center gap-1.5 pl-1 pr-2 text-[12.5px] text-text" title={status}>
          <StateGlyph state={proc?.status === "running" ? "ok" : proc?.status === "crashed" ? "error" : proc?.status === "starting" ? "busy" : "idle"} label={status} size={13} />
          {app}
        </span>
        <button className={btn} onClick={() => setFrameKey((k) => k + 1)} disabled={!src} aria-label="Reload" title="Reload">
          <RotateCw {...I} />
        </button>
        <form
          className="flex min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setFrameKey((k) => k + 1);
          }}
        >
          <label htmlFor={`addr-${app}`} className="sr-only">
            Path
          </label>
          <span className="flex h-[26px] items-center rounded-l-sm border border-r-0 border-border bg-obsidian pl-2 font-mono text-[12px] text-faint">{origin ? origin.replace(/\/$/, "") : "http://localhost"}</span>
          <input
            id={`addr-${app}`}
            className="h-[26px] min-w-0 flex-1 rounded-r-sm border border-border bg-obsidian px-1 font-mono text-[12px] text-text outline-none focus:border-accent"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            spellCheck={false}
          />
        </form>
        <button className={btn} disabled={!src} onClick={() => src && void desktop?.app.openExternal(src)} title="Open in your browser">
          <ExternalLink {...I} /> Browser
        </button>
        {running ? (
          <>
            <button className={btn} onClick={() => void start()} title="Restart the dev server" disabled={busy !== null}>
              <RotateCw {...I} /> Restart
            </button>
            <button className={btn} onClick={() => void desktop?.apps.stop(app)} title="Stop the dev server">
              <Square size={12} strokeWidth={2} /> Stop
            </button>
          </>
        ) : (
          <button className={btn} onClick={() => void start()} disabled={busy !== null} title="npm run dev">
            <Play {...I} /> Run
          </button>
        )}
        <button className={btn} onClick={() => void openDeploy({ kind: "app", name: app })} title="Put this app online">
          <Rocket {...I} /> Deploy
        </button>
        <button className={cx(btn, logOpen && "bg-hover text-bright")} onClick={() => setLogOpen(!logOpen)} aria-pressed={logOpen} title="Dev server log">
          <ScrollText {...I} /> Log
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        {src ? (
          <iframe
            key={frameKey}
            src={src}
            title={`${app} preview`}
            className="h-full w-full border-0 bg-white"
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
          />
        ) : (
          <div className="flex h-full items-center justify-center p-8">
            <div className="max-w-[420px] text-center">
              <p className="text-[15px] text-bright">{missingDeps ? "Install the app's packages first" : proc?.status === "crashed" ? `${app} stopped with an error` : `${app} isn't running`}</p>
              <p className="mt-1.5 text-[13px] leading-[1.5] text-muted">
                {missingDeps
                  ? "Its packages aren't installed yet. Polymuse runs npm install in the app's folder, then starts it."
                  : proc?.status === "crashed"
                    ? "The log below says why. Fix the code and run it again, or ask Muse to."
                    : `Run starts npm run dev in apps/${app}. Code changes reload on their own while it runs.`}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                {missingDeps ? (
                  <button className="flex h-[30px] items-center gap-1.5 rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover disabled:opacity-60" onClick={() => void install()} disabled={busy !== null}>
                    <Download size={13} strokeWidth={2} /> {busy === "install" ? "Installing…" : "Install and run"}
                  </button>
                ) : (
                  <button className="flex h-[30px] items-center gap-1.5 rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover disabled:opacity-60" onClick={() => void start()} disabled={busy !== null}>
                    <Play size={13} strokeWidth={2} /> {busy === "start" ? "Starting…" : "Run"}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {logOpen && (
        <div className="h-[200px] shrink-0 overflow-y-auto border-t border-border bg-panel px-3 py-2 font-mono text-[12px] leading-[1.55] text-text" role="log" aria-label={`${app} log`}>
          {logs?.length ? logs.map((l, i) => <div key={i} className={cx("whitespace-pre-wrap break-words", /error|failed|exception/i.test(l) && "text-error")}>{l}</div>) : <p className="text-muted">Nothing logged yet.</p>}
          <div ref={logEnd} />
        </div>
      )}
    </div>
  );
}
