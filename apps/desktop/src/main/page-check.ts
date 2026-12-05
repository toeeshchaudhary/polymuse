/**
 * Loads a local web page in a hidden window and reports what a person would see: the title,
 * visible text, the controls on the page, console errors and failed requests. Muse uses it to
 * prove a full-stack app actually renders, the way run_workflow proves a workflow runs.
 */
import { BrowserWindow, session } from "electron";

export interface PageReport {
  url: string;
  loaded: boolean;
  title: string;
  text: string;
  controls: string[];
  consoleErrors: string[];
  failedRequests: string[];
}

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/;

export async function checkPage(url: string, opts: { waitMs?: number; script?: string } = {}): Promise<PageReport> {
  if (!LOCAL.test(url)) throw new Error("Only pages on this computer (localhost) can be checked.");
  const ses = session.fromPartition("muse-page-check");
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const req = { urls: ["*://*/*"] };
  ses.webRequest.onCompleted(req, (d) => {
    if (d.statusCode >= 400) failedRequests.push(`${d.method} ${d.url} → ${d.statusCode}`);
  });
  ses.webRequest.onErrorOccurred(req, (d) => {
    if (!/ERR_ABORTED/.test(d.error)) failedRequests.push(`${d.method} ${d.url} → ${d.error}`);
  });

  const w = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    // Hidden windows throttle timers by default, which stalls a dev server's module loading.
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e, to) => {
    if (!LOCAL.test(to)) e.preventDefault();
  });
  w.webContents.on("console-message", (...args: unknown[]) => {
    // Electron ≥ 35 passes one event object; older versions pass (event, level, message, line, source).
    const ev = args[0] as { level?: string | number; message?: string; lineNumber?: number; sourceId?: string };
    const level = ev.level ?? args[1];
    const message = ev.message ?? String(args[2] ?? "");
    if (level === "error" || level === 3) consoleErrors.push(message.slice(0, 500));
  });
  let loaded = false;
  try {
    await Promise.race([
      w.loadURL(url).then(() => (loaded = true)),
      new Promise((_, rej) => setTimeout(() => rej(new Error("The page took more than 20 s to load.")), 20_000))
    ]);
  } catch (e) {
    consoleErrors.push(e instanceof Error ? e.message : String(e));
  }
  // Client-rendered apps start empty: wait until the body has visible text (or 12 s pass),
  // then a little longer for the first API calls to settle.
  const until = Date.now() + 12_000;
  while (loaded && Date.now() < until) {
    const len = await w.webContents.executeJavaScript("(document.body?.innerText || '').trim().length").catch(() => 0);
    if (len > 0) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  await new Promise((r) => setTimeout(r, opts.waitMs ?? 800));
  let snap = { title: "", text: "", controls: [] as string[] };
  try {
    if (opts.script) await w.webContents.executeJavaScript(`(async () => { ${opts.script} })()`);
    if (opts.script) {
      // A click often starts async work (a workflow run, a fetch): wait until the page text stops changing.
      let prev = "";
      let stable = 0;
      for (const end = Date.now() + 6_000; Date.now() < end && stable < 3; ) {
        await new Promise((r) => setTimeout(r, 400));
        const now = await w.webContents.executeJavaScript("document.body?.innerText || ''").catch(() => prev);
        stable = now === prev ? stable + 1 : 0;
        prev = now;
      }
    }
    snap = await w.webContents.executeJavaScript(`(() => {
      const label = (el) => {
        const t = el.tagName.toLowerCase();
        const name = (el.getAttribute("aria-label") || el.innerText || el.value || el.placeholder || el.name || "").trim().slice(0, 60);
        return t === "input" ? \`input[\${el.type}] \${name}\` : \`\${t} \${name}\`;
      };
      return {
        title: document.title,
        text: (document.body?.innerText || "").replace(/\\n{3,}/g, "\\n\\n").slice(0, 4000),
        controls: [...document.querySelectorAll("button, input, select, textarea, a[href]")].slice(0, 40).map(label)
      };
    })()`);
  } catch (e) {
    consoleErrors.push(`Could not read the page: ${e instanceof Error ? e.message : e}`);
  }
  w.destroy();
  ses.webRequest.onCompleted(null);
  ses.webRequest.onErrorOccurred(null);
  return { url, loaded, ...snap, consoleErrors, failedRequests: [...new Set(failedRequests)].slice(0, 20) };
}
