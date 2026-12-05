import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ExtensionDetails, ExtensionTheme } from "@polymuse/ide-protocol";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ExternalLink,
  Loader2,
  PackageMinus,
  PackagePlus,
  Power,
  RotateCcw,
  Sparkles,
  ExternalLink as LinkIcon
} from "lucide-react";
import { desktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { useExtensions } from "../../stores/extensions";
import { useRuntime } from "../../stores/runtime";
import { ExtensionMarkdown } from "./ExtensionMarkdown";
import { ExtensionIcon, formatCount } from "./ExtensionTile";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ExtensionDetailsView({ namespace, name, onBack }: { namespace: string; name: string; onBack: () => void }) {
  const id = `${namespace}.${name}`;
  const installed = useExtensions((s) => s.installed);
  const themes = useExtensions((s) => s.themes);
  const progress = useExtensions((s) => s.progress[id]);
  const activeTheme = useExtensions((s) => s.activeTheme);
  const previewTheme = useExtensions((s) => s.previewTheme);
  const { install, update, uninstall, setEnabled, rollback, applyTheme, preview, cancelPreview } = useExtensions();

  const [details, setDetails] = useState<ExtensionDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [versionKey, setVersionKey] = useState<string>("latest");
  const [working, setWorking] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [tick, setTick] = useState(0);

  const record = installed.find((e) => e.id.toLowerCase() === id.toLowerCase());
  const packageThemes = useMemo(() => themes.filter((t) => t.packageId.toLowerCase() === id.toLowerCase()), [themes, id]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const [v, platform] = versionKey === "latest" ? [undefined, undefined] : versionKey.split("|");
    desktop?.extensions
      .details(namespace, name, v, platform)
      .then((d) => {
        if (alive) {
          setDetails(d);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (alive) {
          setError(errText(e));
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [namespace, name, versionKey, tick]);

  useEffect(() => setConfirmRemove(false), [id]);

  const busy = working || (progress != null && progress.phase !== "done" && progress.phase !== "error");
  const selected = versionKey === "latest" ? undefined : versionKey.split("|")[0];
  const selectedPlatform = versionKey === "latest" ? undefined : versionKey.split("|")[1];
  const latestInstalled = !!record && !!details && record.version === details.version && (record.targetPlatform ?? "universal") === (details.targetPlatform ?? "universal");

  const doInstall = async () => {
    if (!details) return;
    setWorking(true);
    try {
      await install({ namespace, name, version: selected, targetPlatform: selectedPlatform });
    } catch {
      /* toast already shown */
    } finally {
      setWorking(false);
    }
  };

  const doUpdate = async () => {
    if (!record) return;
    setWorking(true);
    try {
      await update(record.id);
    } catch {
      /* toast already shown */
    } finally {
      setWorking(false);
    }
  };

  const openExternal = (url: string) => {
    if (/^https?:\/\//.test(url)) void desktop?.app.openExternal(url);
  };

  const versionOptions = useMemo(() => {
    if (!details) return [];
    const out: { key: string; label: string }[] = [{ key: "latest", label: `Latest (${details.version})` }];
    const seen = new Set<string>();
    for (const v of details.versions) {
      if (v.version === details.version && (v.targetPlatform ?? "universal") === "universal") continue;
      const key = `${v.version}|${v.targetPlatform ?? "universal"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, label: v.targetPlatform && v.targetPlatform !== "universal" ? `${v.version} · ${v.targetPlatform}` : v.version });
      if (out.length >= 30) break;
    }
    return out;
  }, [details]);

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-[35px] shrink-0 items-center gap-1 pl-1.5 pr-2">
        <button
          className="flex h-[22px] w-[22px] items-center justify-center rounded text-muted hover:bg-hover hover:text-bright"
          title="Back to extensions"
          aria-label="Back to extensions"
          onClick={onBack}
        >
          <ArrowLeft size={15} strokeWidth={1.75} />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
          {details?.displayName ?? id}
        </h2>
        <button
          className="flex h-[22px] w-[22px] items-center justify-center rounded text-muted hover:bg-hover hover:text-bright"
          title="Open on Open VSX"
          aria-label="Open on Open VSX"
          onClick={() => openExternal(`https://open-vsx.org/extension/${namespace}/${name}`)}
        >
          <ExternalLink size={13} strokeWidth={1.75} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        {loading && !details ? (
          <p className="flex items-center gap-2 px-4 py-4 text-[12.5px] text-muted" aria-busy="true">
            <Loader2 size={14} className="animate-spin" /> Loading package…
          </p>
        ) : error && !details ? (
          <div className="px-4 py-4">
            <p role="alert" className="text-[12.5px] leading-[1.5] text-error">
              {error}
            </p>
            <button className="mt-2 text-[12px] text-accent-text hover:underline" onClick={() => setTick((t) => t + 1)}>
              Try again
            </button>
          </div>
        ) : details ? (
          <>
            <div className="flex gap-3 px-4 pb-3">
              <ExtensionIcon src={details.iconUrl} name={details.displayName} size={48} />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-[15px] font-semibold leading-tight text-bright">{details.displayName}</h1>
                <p className="mt-0.5 truncate text-[11.5px] text-muted">
                  {details.publisher || details.namespace}
                  {details.verified && <Check size={10} className="ml-1 inline text-accent-text" aria-label="Verified publisher" />}
                  <span aria-hidden> · </span>
                  <span className="tabular">v{details.version}</span>
                </p>
              </div>
            </div>

            {record && (
              <p className="mb-2 px-4 text-[11.5px] text-muted">
                Installed <span className="tabular">v{record.version}</span>
                {!record.enabled && <span className="text-warn"> · disabled</span>}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
              {!record ? (
                <button
                  className="inline-flex h-[26px] items-center gap-1.5 rounded-sm bg-accent px-2.5 text-[12px] font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                  onClick={() => void doInstall()}
                  disabled={busy}
                >
                  {busy ? <Loader2 size={12} className="animate-spin" /> : <PackagePlus size={13} strokeWidth={2} />}
                  Install
                </button>
              ) : !latestInstalled ? (
                <button
                  className="inline-flex h-[26px] items-center gap-1.5 rounded-sm bg-accent px-2.5 text-[12px] font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                  onClick={() => void (versionKey === "latest" ? doUpdate() : doInstall())}
                  disabled={busy}
                >
                  {busy ? <Loader2 size={12} className="animate-spin" /> : <PackagePlus size={13} strokeWidth={2} />}
                  {versionKey === "latest" ? `Update to v${details.version}` : `Install v${details.version}`}
                </button>
              ) : (
                <span className="inline-flex h-[26px] items-center gap-1 rounded-sm border border-border-strong px-2 text-[12px] text-muted">
                  <Check size={12} strokeWidth={2} className="text-success" /> Installed
                </span>
              )}

              {record && (
                <>
                  <ActionButton
                    label={record.enabled ? "Disable" : "Enable"}
                    icon={<Power size={12} strokeWidth={2} />}
                    onClick={() => void setEnabled(record.id, !record.enabled)}
                  />
                  {record.previousVersion && (
                    <ActionButton label={`Roll back`} icon={<RotateCcw size={12} strokeWidth={2} />} onClick={() => void rollback(record.id)} title={`Restore ${record.previousVersion}`} />
                  )}
                  <button
                    className={cx(
                      "inline-flex h-[26px] items-center gap-1 rounded-sm border px-2 text-[12px]",
                      confirmRemove ? "border-error/60 text-error hover:bg-error/10" : "border-border-strong text-muted hover:bg-hover hover:text-text"
                    )}
                    onClick={() => {
                      if (!confirmRemove) return setConfirmRemove(true);
                      setConfirmRemove(false);
                      void uninstall(record.id);
                    }}
                    onBlur={() => setConfirmRemove(false)}
                  >
                    <PackageMinus size={12} strokeWidth={2} />
                    {confirmRemove ? "Confirm" : "Remove"}
                  </button>
                </>
              )}
            </div>

            {versionOptions.length > 1 && (
              <div className="flex items-center gap-2 px-4 pb-3">
                <label htmlFor="extension-version" className="text-[11.5px] text-muted">
                  Version
                </label>
                <div className="relative min-w-0 flex-1">
                  <select
                    id="extension-version"
                    className="h-[24px] w-full appearance-none rounded-sm border border-border-strong bg-slate pl-2 pr-6 text-[12px] text-text focus:border-accent focus:outline-none"
                    value={versionKey}
                    onChange={(e) => setVersionKey(e.target.value)}
                  >
                    {versionOptions.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-muted" />
                </div>
              </div>
            )}

            {busy && progress && (
              <div className="mx-4 mb-3 rounded-sm border border-border bg-slate px-2 py-1.5" aria-live="polite">
                <p className="text-[11.5px] text-text">{progress.message}</p>
                {progress.total && progress.total > 0 ? (
                  <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-border-strong">
                    <div
                      className="h-full bg-accent-text transition-[width] duration-150"
                      style={{ width: `${Math.min(100, Math.round(((progress.received ?? 0) / progress.total) * 100))}%` }}
                    />
                  </div>
                ) : null}
              </div>
            )}

            <CompatibilityNote details={details} />

            {packageThemes.length > 0 && (
              <ThemePicker
                themes={packageThemes}
                activeTheme={activeTheme}
                previewTheme={previewTheme}
                onPreview={(t) => preview(t.id)}
                onApply={(t) => void applyTheme(t.id)}
                onCancel={cancelPreview}
              />
            )}

            {details.features.length > 0 && (
              <div className="px-4 pb-3">
                <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-text">Includes</h3>
                <ul className="space-y-0.5">
                  {details.features.map((f, i) => (
                    <li key={i} className="flex items-center gap-1.5 text-[12px] text-text">
                      <Sparkles size={11} strokeWidth={2} className={f.declarative ? "text-success" : "text-muted"} aria-hidden />
                      {f.label}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <dl className="mx-4 mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-y border-border py-2 text-[11.5px]">
              <dt className="text-muted">Downloads</dt>
              <dd className="text-text tabular">{formatCount(details.downloadCount)}</dd>
              {details.averageRating != null && details.averageRating > 0 && (
                <>
                  <dt className="text-muted">Rating</dt>
                  <dd className="text-text tabular">
                    {details.averageRating.toFixed(1)}/5{details.reviewCount ? ` (${details.reviewCount})` : ""}
                  </dd>
                </>
              )}
              {details.timestamp && (
                <>
                  <dt className="text-muted">Updated</dt>
                  <dd className="text-text">{new Date(details.timestamp).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</dd>
                </>
              )}
              {details.engineRange && (
                <>
                  <dt className="text-muted">Engine</dt>
                  <dd className="text-text">{details.engineRange}</dd>
                </>
              )}
              {details.license && (
                <>
                  <dt className="text-muted">License</dt>
                  <dd className="truncate text-text" title={details.license}>
                    {details.license}
                  </dd>
                </>
              )}
              {details.dependencies.length > 0 && (
                <>
                  <dt className="text-muted">Requires</dt>
                  <dd className="min-w-0 truncate text-text" title={details.dependencies.join(", ")}>
                    {details.dependencies.join(", ")}
                  </dd>
                </>
              )}
            </dl>

            {(details.repository || details.homepage || details.changelogUrl || details.bugs) && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 pb-3">
                {details.repository && <LinkButton label="Repository" onClick={() => openExternal(details.repository!)} />}
                {details.homepage && <LinkButton label="Homepage" onClick={() => openExternal(details.homepage!)} />}
                {details.changelogUrl && <LinkButton label="Changelog" onClick={() => openExternal(details.changelogUrl!)} />}
                {details.bugs && <LinkButton label="Issues" onClick={() => openExternal(details.bugs!)} />}
              </div>
            )}

            {details.readme ? (
              <div className="px-4">
                <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-text">Readme</h3>
                <div className="select-text text-text">
                  <ExtensionMarkdown text={details.readme.slice(0, 40_000)} />
                </div>
                {details.readme.length > 40_000 && (
                  <button className="mt-1 text-[12px] text-accent-text hover:underline" onClick={() => openExternal(`https://open-vsx.org/extension/${namespace}/${name}`)}>
                    Read the rest on Open VSX
                  </button>
                )}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

function ActionButton({ label, icon, onClick, title }: { label: string; icon: ReactNode; onClick: () => void; title?: string }) {
  return (
    <button
      className="inline-flex h-[26px] items-center gap-1 rounded-sm border border-border-strong px-2 text-[12px] text-muted hover:bg-hover hover:text-text"
      onClick={onClick}
      title={title ?? label}
    >
      {icon}
      {label}
    </button>
  );
}

function LinkButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="inline-flex items-center gap-1 text-[12px] text-accent-text hover:underline" onClick={onClick}>
      <LinkIcon size={11} strokeWidth={2} aria-hidden />
      {label}
    </button>
  );
}

function CompatibilityNote({ details }: { details: ExtensionDetails }) {
  const c = details.compatibility;
  if (c === "unknown") return null;
  const tone = c === "supported" ? "text-success" : c === "partial" ? "text-warn" : "text-muted";
  const title = c === "supported" ? "Works in Polymuse" : c === "partial" ? "Partially supported" : "Not activatable yet";
  const detail =
    c === "supported"
      ? "Its themes and snippets run natively, offline."
      : c === "partial"
        ? "Declarative parts work; code contributions wait for the extension host."
        : "Polymuse can install it, but nothing in it activates yet.";
  return (
    <div className="mx-4 mb-3 rounded-sm border border-border bg-slate/60 px-2.5 py-2">
      <p className={cx("text-[12px] font-medium", tone)}>{title}</p>
      <p className="mt-0.5 text-[11.5px] leading-[1.45] text-muted">{detail}</p>
    </div>
  );
}

function ThemePicker({
  themes,
  activeTheme,
  previewTheme,
  onPreview,
  onApply,
  onCancel
}: {
  themes: ExtensionTheme[];
  activeTheme: string | null;
  previewTheme: string | null;
  onPreview: (t: ExtensionTheme) => void;
  onApply: (t: ExtensionTheme) => void;
  onCancel: () => void;
}) {
  return (
    <div className="px-4 pb-3">
      <div className="mb-1 flex items-center gap-2">
        <h3 className="flex-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-text">Color themes</h3>
        {previewTheme && (
          <button className="text-[11px] text-accent-text hover:underline" onClick={onCancel}>
            Cancel preview
          </button>
        )}
      </div>
      <ul className="space-y-1">
        {themes.map((t) => {
          const active = activeTheme === t.id;
          const previewing = previewTheme === t.id;
          return (
            <li key={t.id} className="flex items-center gap-2">
              <ThemeSwatch theme={t} />
              <button
                className="min-w-0 flex-1 truncate text-left text-[12.5px] text-text hover:text-bright"
                onClick={() => onPreview(t)}
                title={`Preview ${t.label}`}
              >
                {t.label}
                {previewing && <span className="ml-1 text-[10.5px] text-muted">preview</span>}
              </button>
              <button
                className={cx(
                  "h-[22px] shrink-0 rounded-sm px-2 text-[11.5px]",
                  active ? "border border-success/40 text-success" : "border border-border-strong text-muted hover:bg-hover hover:text-text"
                )}
                onClick={() => onApply(t)}
                aria-pressed={active}
              >
                {active ? "Applied" : "Apply"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ThemeSwatch({ theme }: { theme: ExtensionTheme }) {
  const colors = theme.colors;
  const bg = colors["editor.background"] ?? "#1f1f1f";
  const fg = colors["editor.foreground"] ?? "#cccccc";
  const accent = colors["button.background"] ?? colors["focusBorder"] ?? colors["activityBarBadge.background"] ?? fg;
  return (
    <span className="flex h-[18px] w-[18px] shrink-0 overflow-hidden rounded-sm border border-border-strong" aria-hidden>
      <span className="h-full w-1/2" style={{ background: bg }} />
      <span className="flex h-full w-1/2 flex-col">
        <span className="h-1/2" style={{ background: fg }} />
        <span className="h-1/2" style={{ background: accent }} />
      </span>
    </span>
  );
}
