import { useEffect, useState } from "react";
import type { ExtensionSummary, InstalledExtension } from "@polymuse/ide-protocol";
import { Check, Download, RefreshCw } from "lucide-react";
import { desktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";

/** Icons are fetched by the main process and cached as data URLs; the renderer never hits the network. */
const iconCache = new Map<string, string | null>();

export type ExtensionLike = Pick<
  ExtensionSummary,
  "id" | "namespace" | "name" | "displayName" | "description" | "publisher" | "version" | "iconUrl" | "downloadCount" | "features" | "compatibility"
> & {
  installed?: boolean;
  installedVersion?: string;
  updateAvailable?: boolean;
};

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

/** One row in the catalog or the installed list. The whole row is the target. */
export function ExtensionTile({ ext, onClick, meta }: { ext: ExtensionLike; onClick: () => void; meta?: string }) {
  const installedVersion = ext.installedVersion;
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full gap-2.5 px-4 py-2 text-left hover:bg-hover focus-visible:bg-hover"
      aria-label={`${ext.displayName}${ext.installed ? ", installed" : ""}`}
    >
      <ExtensionIcon src={ext.iconUrl} name={ext.displayName} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-bright">{ext.displayName}</span>
          {ext.installed && <Check size={13} strokeWidth={2} className="shrink-0 text-success" aria-label="Installed" />}
          {ext.updateAvailable && <RefreshCw size={11} strokeWidth={2} className="shrink-0 text-accent-text" aria-label="Update available" />}
        </div>
        {ext.description && <p className="mt-0.5 line-clamp-2 text-[12px] leading-[1.4] text-muted">{ext.description}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-faint">
          <span className="truncate">{ext.publisher || ext.namespace}</span>
          <span aria-hidden>·</span>
          <span className="tabular">v{ext.version}</span>
          {installedVersion && installedVersion !== ext.version && (
            <>
              <span aria-hidden>·</span>
              <span className="text-muted tabular">installed {installedVersion}</span>
            </>
          )}
          {ext.downloadCount > 0 && (
            <>
              <span aria-hidden>·</span>
              <span className="inline-flex items-center gap-0.5 tabular">
                <Download size={10} strokeWidth={2} aria-hidden />
                {formatCount(ext.downloadCount)}
              </span>
            </>
          )}
          {ext.compatibility === "partial" && (
            <span className="rounded-sm border border-warn/40 px-1 text-[10px] leading-[15px] text-warn" title="Some features need an extension host">
              Partial
            </span>
          )}
          {ext.compatibility === "unsupported" && (
            <span className="rounded-sm border border-border-strong px-1 text-[10px] leading-[15px] text-muted" title="Polymuse cannot activate this package yet">
              Inert
            </span>
          )}
        </div>
        {meta && <p className="mt-0.5 truncate text-[11px] text-faint">{meta}</p>}
      </div>
    </button>
  );
}

export function ExtensionIcon({ src, name, size = 36 }: { src?: string; name: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(() => (src ? iconCache.get(src) ?? null : null));
  useEffect(() => {
    let alive = true;
    if (!src || !desktop?.extensions) {
      setUrl(null);
      return;
    }
    if (iconCache.has(src)) {
      setUrl(iconCache.get(src) ?? null);
      return;
    }
    desktop.extensions
      .icon(src)
      .then((value) => {
        iconCache.set(src, value);
        if (alive) setUrl(value);
      })
      .catch(() => {
        if (alive) setUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [src]);
  return (
    <div className="shrink-0 overflow-hidden rounded" style={{ width: size, height: size }} aria-hidden>
      {url ? (
        <img
          src={url}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain"
          onError={(e) => {
            const img = e.currentTarget;
            img.style.display = "none";
            img.nextElementSibling?.classList.remove("hidden");
          }}
        />
      ) : null}
      <div
        className={cx("flex h-full w-full items-center justify-center rounded bg-slate text-[15px] font-semibold text-muted", url && "hidden")}
      >
        {name.trim().charAt(0).toUpperCase() || "?"}
      </div>
    </div>
  );
}

export function installedMeta(ext: InstalledExtension): string {
  const bits = [ext.source === "vsix" ? "Local VSIX" : "Open VSX"];
  if (ext.targetPlatform && ext.targetPlatform !== "universal") bits.push(ext.targetPlatform);
  if (!ext.enabled) bits.push("disabled");
  if (ext.previousVersion) bits.push(`rollback: v${ext.previousVersion}`);
  return bits.join(" · ");
}
