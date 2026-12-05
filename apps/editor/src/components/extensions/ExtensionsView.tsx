import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2, PackagePlus, RefreshCw, Search, X } from "lucide-react";
import { cx } from "../../lib/ui";
import { useExtensions } from "../../stores/extensions";
import { ExtensionDetailsView, ThemeSwatch } from "./ExtensionDetailsView";
import { ExtensionTile, installedMeta } from "./ExtensionTile";
import { SideHeader, SideIconButton, SideSection } from "../sidebar/SideHeader";

const SORTS = [
  { value: "relevance", label: "Relevance" },
  { value: "downloadCount", label: "Downloads" },
  { value: "averageRating", label: "Rating" },
  { value: "timestamp", label: "Recently updated" },
  { value: "name", label: "Name" }
];

export function ExtensionsView() {
  const [open, setOpen] = useState<{ namespace: string; name: string } | null>(null);
  if (open) return <ExtensionDetailsView namespace={open.namespace} name={open.name} onBack={() => setOpen(null)} />;
  return <Catalog onOpen={(ext) => setOpen({ namespace: ext.namespace, name: ext.name })} />;
}

function Catalog({ onOpen }: { onOpen: (ext: { namespace: string; name: string }) => void }) {
  const { ready, error, installed, themes, snippets, activeTheme, previewTheme, progress, tab, setTab, query, sortBy, results, total, searching, searchError, rateLimited } =
    useExtensions();
  const { search, loadMore, installVsix, reloadContributions, applyTheme, preview, cancelPreview } = useExtensions();
  const [input, setInput] = useState(query);
  const [installing, setInstalling] = useState(false);
  const [themesOpen, setThemesOpen] = useState(true);
  const [packagesOpen, setPackagesOpen] = useState(true);
  const [snippetsOpen, setSnippetsOpen] = useState(true);

  useEffect(() => {
    if (tab !== "browse") return;
    const t = setTimeout(() => {
      const s = useExtensions.getState();
      if (input !== s.query || !s.results.length) void s.search(input);
    }, 300);
    return () => clearTimeout(t);
  }, [input, sortBy, tab]);

  const activeProgress = useMemo(
    () => Object.values(progress).filter((p) => p.phase !== "done" && p.phase !== "error" && !installed.some((i) => i.id === p.id)),
    [progress, installed]
  );

  const doVsix = async () => {
    setInstalling(true);
    try {
      await installVsix();
    } catch {
      /* toast already shown */
    } finally {
      setInstalling(false);
    }
  };

  const refresh = () => {
    void useExtensions.getState().init();
    void reloadContributions();
    if (tab === "browse") void search(query, sortBy);
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <SideHeader title="Extensions">
        <SideIconButton label="Refresh" onClick={refresh}>
          <RefreshCw size={13} strokeWidth={1.75} />
        </SideIconButton>
        <SideIconButton label="Install from VSIX…" onClick={() => void doVsix()} disabled={installing}>
          {installing ? <Loader2 size={13} className="animate-spin" /> : <PackagePlus size={14} strokeWidth={1.75} />}
        </SideIconButton>
      </SideHeader>

      <div role="tablist" aria-label="Extension views" className="flex h-[30px] shrink-0 items-stretch gap-4 border-b border-border px-4">
        {(
          [
            ["browse", "Browse"],
            ["installed", `Installed${installed.length ? ` ${installed.length}` : ""}`]
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={cx(
              "relative text-[11px] font-semibold uppercase tracking-[0.06em]",
              tab === id ? "text-bright" : "text-muted hover:text-text"
            )}
            onClick={() => setTab(id)}
          >
            {label}
            {tab === id && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent" aria-hidden />}
          </button>
        ))}
      </div>

      {tab === "browse" ? (
        <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 px-3 pb-1.5 pt-2">
            <div className="relative">
              <Search size={13} strokeWidth={2} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <input
                className="h-[26px] w-full rounded-sm border border-border-strong bg-input pl-7 pr-7 text-[13px] text-bright placeholder:text-muted focus:border-accent focus:outline-none"
                placeholder="Search Open VSX"
                aria-label="Search Open VSX extensions"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void search(input);
                  if (e.key === "Escape" && input) setInput("");
                }}
              />
              {input && (
                <button
                  className="absolute right-1 top-1/2 flex h-[20px] w-[20px] -translate-y-1/2 items-center justify-center rounded text-muted hover:bg-hover hover:text-bright"
                  aria-label="Clear search"
                  onClick={() => {
                    setInput("");
                    void search("");
                  }}
                >
                  <X size={12} strokeWidth={2} />
                </button>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <select
                  aria-label="Sort results"
                  className="h-[22px] w-full appearance-none rounded-sm border border-border bg-panel pl-1.5 pr-5 text-[11.5px] text-muted hover:text-text focus:border-accent focus:outline-none"
                  value={sortBy}
                  onChange={(e) => void search(input, e.target.value)}
                >
                  {SORTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      Sort: {s.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={11} className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              </div>
              {searching && <Loader2 size={13} className="shrink-0 animate-spin text-muted" aria-label="Searching" />}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pb-3">
            {error ? (
              <div className="px-4 py-4">
                <p role="alert" className="text-[12.5px] leading-[1.5] text-text">
                  {error}
                </p>
                <button className="mt-2 text-[12px] text-accent-text hover:underline" onClick={refresh}>
                  Retry
                </button>
              </div>
            ) : !ready || (!results.length && searching) ? (
              <p className="flex items-center gap-2 px-4 py-3 text-[12.5px] text-muted" aria-busy="true">
                <Loader2 size={13} className="animate-spin" /> Searching the registry…
              </p>
            ) : searchError && !results.length ? (
              <div className="px-4 py-4">
                <p role="alert" className="text-[12.5px] leading-[1.5] text-text">
                  {searchError}
                </p>
                <button className="mt-2 text-[12px] text-accent-text hover:underline" onClick={() => void search(input)}>
                  Try again
                </button>
              </div>
            ) : results.length === 0 ? (
              <div className="px-5 py-6 text-center">
                <p className="text-[13px] text-text">No extensions found</p>
                <p className="mt-1 text-[12px] leading-[1.5] text-muted">
                  Try a different name, or clear the search to browse popular packages.
                </p>
                {input && (
                  <button
                    className="mt-2 text-[12px] text-accent-text hover:underline"
                    onClick={() => {
                      setInput("");
                      void search("");
                    }}
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : (
              <>
                {results.map((ext) => {
                  const rec = installed.find((i) => i.id.toLowerCase() === ext.id.toLowerCase());
                  return (
                    <ExtensionTile
                      key={ext.id}
                      ext={{ ...ext, installed: !!rec, installedVersion: rec?.version, updateAvailable: !!rec && rec.version !== ext.version }}
                      onClick={() => onOpen(ext)}
                    />
                  );
                })}
                {rateLimited && <p className="px-4 py-2 text-[11.5px] text-warn">The registry is rate-limiting requests; showing what it returned.</p>}
                <div className="flex items-center justify-between px-4 pt-2">
                  <span className="text-[11px] text-faint tabular">
                    {results.length} of {total}
                  </span>
                  {results.length < total && (
                    <button
                      className="rounded-sm border border-border-strong px-2 py-0.5 text-[11.5px] text-text hover:bg-hover disabled:opacity-50"
                      onClick={() => void loadMore()}
                      disabled={searching}
                    >
                      {searching ? "Loading…" : "Load more"}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto pb-4">
          <SideSection title="Color themes" open={themesOpen} onToggle={() => setThemesOpen(!themesOpen)}>
            {previewTheme && (
              <div className="mb-1 flex items-center gap-2 border-b border-border bg-slate/50 px-4 py-1">
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                  Previewing <span className="text-text">{themes.find((t) => t.id === previewTheme)?.label ?? previewTheme}</span>
                </span>
                <button className="shrink-0 text-[11.5px] text-accent-text hover:underline" onClick={cancelPreview}>
                  Cancel
                </button>
              </div>
            )}
            <ul>
              <li>
                <button
                  className="flex w-full items-center gap-2 px-4 py-1.5 text-left hover:bg-hover"
                  onClick={() => void applyTheme(null)}
                >
                  <span className="h-[18px] w-[18px] shrink-0 rounded-sm border border-border-strong bg-[linear-gradient(135deg,#1f1f1f_50%,#0078d4_50%)]" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-text">Polymuse Dark</span>
                  {!activeTheme ? <span className="text-[11px] text-success">Applied</span> : <span className="text-[11px] text-faint">Apply</span>}
                </button>
              </li>
              {themes.map((t) => {
                const active = activeTheme === t.id;
                const previewing = previewTheme === t.id;
                return (
                  <li key={t.id} className="group flex items-center gap-2 px-4 py-1.5 hover:bg-hover">
                    <ThemeSwatch theme={t} />
                    <button className="min-w-0 flex-1 text-left" onClick={() => preview(t.id)} title={`Preview ${t.label}`}>
                      <span className="block truncate text-[12.5px] text-text">{t.label}</span>
                      <span className="block truncate text-[11px] text-faint">
                        {t.packageName}
                        {previewing ? " · previewing" : ""}
                      </span>
                    </button>
                    <button
                      className={cx(
                        "h-[22px] shrink-0 rounded-sm px-2 text-[11.5px]",
                        active ? "border border-success/40 text-success" : "border border-border-strong text-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-text focus:opacity-100"
                      )}
                      onClick={() => void applyTheme(t.id)}
                      aria-pressed={active}
                    >
                      {active ? "Applied" : "Apply"}
                    </button>
                  </li>
                );
              })}
            </ul>
            {!themes.length && <p className="px-4 pb-2 text-[11.5px] leading-[1.45] text-muted">Install a theme package to preview and apply its color themes.</p>}
          </SideSection>

          <SideSection title="Installed packages" open={packagesOpen} onToggle={() => setPackagesOpen(!packagesOpen)}>
            {installed.length === 0 ? (
              <div className="px-4 pb-3">
                <p className="text-[12.5px] leading-[1.5] text-muted">No extensions installed yet.</p>
                <button className="mt-1.5 text-[12px] text-accent-text hover:underline" onClick={() => setTab("browse")}>
                  Browse Open VSX
                </button>
              </div>
            ) : (
              <ul>
                {installed.map((ext) => (
                  <li key={ext.id}>
                    <ExtensionTile
                      ext={{
                        ...ext,
                        installed: true,
                        installedVersion: ext.version,
                        version: ext.version,
                        downloadCount: 0,
                        features: ext.features,
                        compatibility: ext.compatibility
                      }}
                      meta={installedMeta(ext)}
                      onClick={() => onOpen(ext)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {activeProgress.length > 0 && (
              <ul className="border-t border-border pt-1">
                {activeProgress.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 px-4 py-1 text-[11.5px] text-muted">
                    <Loader2 size={11} className="animate-spin" />
                    <span className="truncate">{p.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </SideSection>

          {snippets.length > 0 && (
            <SideSection title="Snippet packs" open={snippetsOpen} onToggle={() => setSnippetsOpen(!snippetsOpen)}>
              <ul className="pb-2">
                {snippets.map((s) => (
                  <li key={s.id} className="px-4 py-1 text-[11.5px] text-muted">
                    <span className="text-text">{s.packageName}</span>
                    <span className="text-faint">
                      {" "}
                      · {s.language === "global" ? "all languages" : s.language} · {s.snippets.length} snippets
                    </span>
                  </li>
                ))}
              </ul>
            </SideSection>
          )}

          <p className="px-4 pt-3 text-[11px] leading-[1.45] text-faint">
            Installed themes and snippets work offline. Code contributions are inspected and installed, but activate once the extension host lands.
          </p>
        </div>
      )}
    </section>
  );
}
