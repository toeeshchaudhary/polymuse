/**
 * Open VSX registry client. The main process is the only side that touches the network;
 * the renderer gets plain typed objects. HTTPS is enforced on every hop, redirect
 * destinations included, and every response is bounded.
 */
import type {
  ExtensionDetails,
  ExtensionSearchOptions,
  ExtensionSearchResult,
  ExtensionSummary,
  ExtensionVersion
} from "@polymuse/ide-protocol";
import { parseManifest, summarizeContributions } from "./manifest";

const DEFAULT_BASE = "https://open-vsx.org";
export const MAX_JSON_BYTES = 4 * 1024 * 1024;
export const MAX_README_BYTES = 256 * 1024;
const MAX_ICON_BYTES = 512 * 1024;
const iconCache = new Map<string, string | null>();
const REQUEST_TIMEOUT_MS = 20_000;

export function registryBase(): string {
  const raw = process.env.POLYMUSE_OPENVSX_URL || DEFAULT_BASE;
  return raw.replace(/\/+$/, "");
}

function httpsUrl(raw: string): string {
  const u = new URL(raw, registryBase() + "/");
  if (u.protocol !== "https:") throw new Error(`Refusing a non-HTTPS registry URL: ${raw}`);
  return u.toString();
}

function sameRegistry(url: string): boolean {
  try {
    return new URL(url).origin === new URL(registryBase()).origin;
  } catch {
    return false;
  }
}

/** Follow redirects manually so each destination can be checked for HTTPS. */
export async function safeFetch(url: string, opts: { timeoutMs?: number; maxBytes?: number; accept?: string } = {}): Promise<Response> {
  let current = httpsUrl(url);
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(opts.timeoutMs ?? REQUEST_TIMEOUT_MS),
      headers: {
        accept: opts.accept ?? "application/json",
        "user-agent": "Polymuse/0.3 (+https://polymuse.dev)"
      }
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new Error(`Registry redirect without a Location header (${res.status}).`);
      current = httpsUrl(new URL(location, current).toString());
      await res.body?.cancel();
      continue;
    }
    return res;
  }
  throw new Error("Too many registry redirects.");
}

async function readBounded(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error(`Response is larger than ${(maxBytes / 1024 / 1024).toFixed(1)} MB.`);
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw new Error(`Response is larger than ${(maxBytes / 1024 / 1024).toFixed(1)} MB.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function getJson<T>(path: string): Promise<T> {
  const res = await safeFetch(`${registryBase()}${path}`);
  if (res.status === 429) throw Object.assign(new Error("The registry is rate-limiting requests. Try again in a moment."), { rateLimited: true });
  if (!res.ok) throw new Error(`Registry request failed (${res.status} ${res.statusText}).`);
  const buf = await readBounded(res, MAX_JSON_BYTES);
  try {
    return JSON.parse(buf.toString("utf8")) as T;
  } catch {
    throw new Error("The registry returned invalid JSON.");
  }
}

/** Fetch a package icon in the main process; returns a data URL or null. */
export async function fetchIcon(url?: string): Promise<string | null> {
  if (!url) return null;
  let target: string;
  try {
    target = new URL(url, registryBase() + "/").toString();
  } catch {
    return null;
  }
  if (!/^https:\/\//i.test(target)) return null;
  if (iconCache.has(target)) return iconCache.get(target) ?? null;
  let value: string | null = null;
  try {
    const res = await safeFetch(target, { accept: "image/png, image/jpeg, image/gif, image/webp, image/svg+xml", maxBytes: MAX_ICON_BYTES });
    if (res.ok) {
      const mime = (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
      if (/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(mime)) {
        const buf = await readBounded(res, MAX_ICON_BYTES);
        if (buf.length) value = `data:${mime};base64,${buf.toString("base64")}`;
      }
    }
  } catch {
    value = null;
  }
  if (iconCache.size > 120) iconCache.clear();
  iconCache.set(target, value);
  return value;
}

async function getText(url: string, maxBytes: number): Promise<string | null> {
  try {
    const res = await safeFetch(url, { accept: "text/plain, text/markdown, */*", maxBytes });
    if (!res.ok) return null;
    return (await readBounded(res, maxBytes)).toString("utf8");
  } catch {
    return null;
  }
}

/* ---------- Open VSX wire shapes (only the fields used here) ---------- */

interface WireFiles {
  download?: string;
  icon?: string;
  readme?: string;
  changelog?: string;
  license?: string;
  manifest?: string;
  sha256?: string;
}

interface WireExtension {
  namespace?: string;
  name?: string;
  version?: string;
  targetPlatform?: string;
  timestamp?: string;
  displayName?: string;
  description?: string;
  averageRating?: number;
  reviewCount?: number;
  downloadCount?: number;
  verified?: boolean;
  deprecated?: boolean;
  publisher?: { loginName?: string; login?: string; displayName?: string };
  files?: WireFiles;
  engines?: Record<string, string>;
  categories?: string[];
  tags?: string[];
  license?: string;
  repository?: string;
  homepage?: string;
  bugs?: string;
  preview?: boolean;
  downloadable?: boolean;
  dependencies?: unknown[];
  extensionDependencies?: string[];
  allVersions?: Record<string, string>;
  allTargetPlatformVersions?: WireExtension[];
  downloads?: Record<string, string>;
  downloadSizes?: Record<string, number>;
}

interface WireSearch {
  extensions?: WireExtension[];
  offset?: number;
  totalSize?: number;
}

const displayName = (e: WireExtension) => e.displayName || e.name || e.namespace || "Extension";
const publisherOf = (e: WireExtension) => e.publisher?.loginName || e.publisher?.login || e.publisher?.displayName || e.namespace || "";

function toSummary(e: WireExtension, platform?: string): ExtensionSummary {
  const namespace = e.namespace ?? "";
  const name = e.name ?? "";
  return {
    id: `${namespace}.${name}`,
    namespace,
    name,
    displayName: displayName(e),
    publisher: publisherOf(e),
    version: e.version ?? "",
    targetPlatform: platform ?? e.targetPlatform,
    description: e.description ?? "",
    downloadCount: e.downloadCount ?? 0,
    averageRating: e.averageRating,
    reviewCount: e.reviewCount,
    timestamp: e.timestamp,
    iconUrl: e.files?.icon,
    verified: e.verified,
    deprecated: e.deprecated,
    features: [],
    compatibility: "unknown"
  };
}

const SORTS = new Set(["relevance", "downloadCount", "averageRating", "timestamp", "name"]);

export async function searchExtensions(query: string, opts: ExtensionSearchOptions = {}): Promise<ExtensionSearchResult> {
  if (!opts || typeof opts !== "object") opts = {};
  const requestedSize = Number(opts.size ?? 24);
  const requestedOffset = Number(opts.offset ?? 0);
  const size = Math.min(50, Math.max(1, Number.isFinite(requestedSize) ? Math.floor(requestedSize) : 24));
  const offset = Number.isFinite(requestedOffset) ? Math.max(0, Math.floor(requestedOffset)) : 0;
  const params = new URLSearchParams({
    query: query.trim(),
    size: String(size),
    offset: String(offset),
    includeAllVersions: "false"
  });
  if (opts.sortBy && SORTS.has(opts.sortBy) && opts.sortBy !== "relevance") {
    params.set("sortBy", opts.sortBy);
    params.set("sortOrder", opts.sortOrder ?? "desc");
  }
  try {
    const wire = await getJson<WireSearch>(`/api/-/search?${params.toString()}`);
    return {
      extensions: (wire.extensions ?? []).map((e) => toSummary(e)),
      total: wire.totalSize ?? 0,
      offset: wire.offset ?? offset
    };
  } catch (e) {
    if ((e as { rateLimited?: boolean }).rateLimited) return { extensions: [], total: 0, offset, rateLimited: true };
    throw e;
  }
}

function versionPath(namespace: string, name: string, version: string, platform?: string): string {
  const base = `/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;
  if (!version || version === "latest") return base;
  return platform && platform !== "universal" ? `${base}/${encodeURIComponent(platform)}/${encodeURIComponent(version)}` : `${base}/${encodeURIComponent(version)}`;
}

export async function fetchDetails(namespace: string, name: string, version?: string, targetPlatform?: string): Promise<ExtensionDetails> {
  const wire = await getJson<WireExtension>(versionPath(namespace, name, version ?? "latest", targetPlatform));
  const summary = toSummary(wire, targetPlatform);

  const versions: ExtensionVersion[] = [];
  const seen = new Set<string>();
  for (const [v, url] of Object.entries(wire.allVersions ?? {})) {
    if (v === "latest") continue;
    versions.push({ version: v, targetPlatform: "universal", timestamp: undefined });
    seen.add(`universal/${v}`);
    void url;
  }
  for (const v of wire.allTargetPlatformVersions ?? []) {
    if (!v.version) continue;
    const platform = v.targetPlatform ?? "universal";
    const key = `${platform}/${v.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    versions.push({
      version: v.version,
      targetPlatform: platform,
      timestamp: v.timestamp,
      engines: v.engines,
      downloadUrl: v.files?.download ?? v.downloads?.[platform],
      sha256Url: v.files?.sha256
    });
  }
  if (!versions.length && wire.version) versions.push({ version: wire.version, targetPlatform: wire.targetPlatform ?? "universal", downloadUrl: wire.files?.download, sha256Url: wire.files?.sha256 });

  let features: ExtensionSummary["features"] = [];
  let compatibility: ExtensionSummary["compatibility"] = "unknown";
  let compatibilityDetail = "Inspect the package to see which features activate.";
  const contributionIds: string[] = [];
  let manifestText: string | null = null;
  if (wire.files?.manifest) manifestText = await getText(wire.files.manifest, MAX_JSON_BYTES);
  if (manifestText) {
    try {
      const summary2 = summarizeContributions(parseManifest(manifestText));
      features = summary2.features;
      compatibility = summary2.compatibility;
      compatibilityDetail = summary2.compatibilityDetail;
      contributionIds.push(...summary2.contributionIds);
    } catch {
      compatibility = "unsupported";
      compatibilityDetail = "The package manifest could not be read.";
    }
  }

  const readme = wire.files?.readme ? ((await getText(wire.files.readme, MAX_README_BYTES)) ?? undefined) : undefined;

  return {
    ...summary,
    features,
    compatibility,
    compatibilityDetail,
    versions,
    categories: wire.categories ?? [],
    tags: wire.tags ?? [],
    license: wire.license,
    repository: typeof wire.repository === "string" ? wire.repository : undefined,
    homepage: wire.homepage,
    bugs: typeof wire.bugs === "string" ? wire.bugs : undefined,
    changelogUrl: wire.files?.changelog,
    readmeUrl: wire.files?.readme,
    readme,
    engineRange: wire.engines?.vscode,
    activationEvents: [],
    dependencies: (wire.extensionDependencies ?? []).filter((x): x is string => typeof x === "string"),
    contributionIds,
    iconUrl: wire.files?.icon
  };
}

/** Pick the newest stable universal release; falls back to the registry's "latest". */
export async function pickVersion(namespace: string, name: string, requested?: string, platform?: string): Promise<{ version: string; platform: string; downloadUrl: string; sha256Url?: string }> {
  const wire = await getJson<WireExtension>(versionPath(namespace, name, requested ?? "latest", platform));
  const chosenPlatform = targetPlatformOf(wire, platform);
  const downloadUrl = wire.files?.download ?? wire.downloads?.[chosenPlatform];
  if (!downloadUrl) throw new Error("The registry did not provide a download URL for this package.");
  return {
    version: wire.version ?? requested ?? "",
    platform: chosenPlatform,
    downloadUrl,
    sha256Url: wire.files?.sha256
  };
}

function targetPlatformOf(wire: WireExtension, requested?: string): string {
  if (requested) return requested;
  if (wire.files?.download) return wire.targetPlatform ?? "universal";
  const universal = wire.downloads?.universal;
  if (universal) return "universal";
  const first = Object.keys(wire.downloads ?? {})[0];
  if (first) return first;
  return wire.targetPlatform ?? "universal";
}

/** Read a registry digest file (plain hex); null when absent or malformed. */
export async function fetchDigest(url: string | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    if (!sameRegistry(url) && !/^https:\/\//.test(url)) return null;
    const res = await safeFetch(url, { accept: "text/plain", maxBytes: 4096 });
    if (!res.ok) return null;
    const text = (await readBounded(res, 4096)).toString("utf8").trim().split(/\s+/)[0] ?? "";
    return /^[a-f0-9]{64}$/i.test(text) ? text.toLowerCase() : null;
  } catch {
    return null;
  }
}
