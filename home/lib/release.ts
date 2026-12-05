import { site } from "@/lib/site";

export type Release = { version: string; installer: string | null };

/**
 * The latest GitHub release: its version and its Windows installer URL. CI publishes one per push
 * to main. Cached for five minutes; falls back to site.version when GitHub can't be reached.
 */
export async function latestRelease(): Promise<Release> {
  try {
    const res = await fetch(`https://api.github.com/repos/${site.repo}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "polymuse-site" },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) throw new Error(String(res.status));
    const release = (await res.json()) as { tag_name?: string; assets?: { name: string; browser_download_url: string }[] };
    return {
      version: release.tag_name?.replace(/^v/, "") ?? site.version,
      installer: release.assets?.find((a) => /^Polymuse-Setup-.*\.exe$/.test(a.name))?.browser_download_url ?? null
    };
  } catch {
    return { version: site.version, installer: null };
  }
}
