import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { latestRelease } from "@/lib/release";
import { site } from "@/lib/site";

export const dynamic = "force-dynamic";

/**
 * Where /download sends people, in order:
 * 1. NEXT_PUBLIC_DOWNLOAD_URL, if set.
 * 2. The Windows installer of the latest GitHub release (CI publishes one per push to main).
 * 3. Local: the newest Polymuse-Setup-*.exe from apps/desktop/dist-installer*.
 */
const installer = /^Polymuse-Setup-.*\.exe$/;

function localInstaller(): string | null {
  const desktop = path.resolve(process.cwd(), "..", "apps", "desktop");
  if (!existsSync(desktop)) return null;
  const found = readdirSync(desktop)
    .filter((d) => d.startsWith("dist-installer"))
    .flatMap((d) => {
      try {
        return readdirSync(path.join(desktop, d))
          .filter((f) => installer.test(f))
          .map((f) => path.join(desktop, d, f));
      } catch {
        return [];
      }
    })
    .map((file) => ({ file, mtime: statSync(file).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return found[0]?.file ?? null;
}

const unavailable = `<!doctype html><meta charset="utf-8"><title>Download unavailable · ${site.name}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#181818;color:#e7e7e7;font:16px/1.55 'Segoe UI',system-ui,sans-serif">
<main style="max-width:44ch;padding:24px"><h1 style="font-weight:560;letter-spacing:-.03em">The installer isn't available right now.</h1>
<p style="color:#acacac">No build of Polymuse ${site.version} is published yet. You can build it from source; the guide covers the requirements.</p>
<p><a style="color:#80c3ff" href="/guide#start">Open the guide →</a></p></main></body>`;

export async function GET() {
  const hosted = process.env.NEXT_PUBLIC_DOWNLOAD_URL;
  if (hosted) return Response.redirect(hosted, 302);

  const released = (await latestRelease()).installer;
  if (released) return Response.redirect(released, 302);

  const file = localInstaller();
  if (!file) {
    // GitHub's API was unreachable or rate limited: the releases page still has the installer.
    if (process.env.NODE_ENV === "production") return Response.redirect(`https://github.com/${site.repo}/releases/latest`, 302);
    return new Response(unavailable, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  const name = path.basename(file);
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(statSync(file).size),
      "Content-Disposition": `attachment; filename="${name}"`
    }
  });
}
