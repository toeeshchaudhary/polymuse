/**
 * Deploy: the desktop's half of the deploy client.
 *
 * Packs the open project with `@polymuse/deploy-client`, uploads to the configured
 * `polymuse-deploy` server, and streams build phases to the renderer as `deploy:event`.
 * The token never leaves the main process: the renderer only sees `hasToken`.
 */
import { getSettings, updateSettings } from "./settings";
import type { DeployEvent, DeployRequest, DeploySettings, DeploySettingsPatch, DeployTestResult, Deployment, TargetCandidate } from "@polymuse/ide-protocol";
import { DeployClient, DeployClientError, packProject, resolveTargets } from "@polymuse/deploy-client";

export function deploySettingsView(): DeploySettings {
  const { url, token } = getSettings().deploy;
  return {
    url,
    hasToken: Boolean(token),
    ...(token ? { tokenHint: token.slice(-4) } : {})
  };
}

export function saveDeploySettings(patch: DeploySettingsPatch): DeploySettings {
  const cur = getSettings().deploy;
  const url = typeof patch.url === "string" ? patch.url.trim().replace(/\/+$/, "") : cur.url;
  const token = typeof patch.token === "string" ? patch.token.trim() : cur.token;
  updateSettings({ deploy: { url, token } });
  return deploySettingsView();
}

function client(): DeployClient | null {
  const { url, token } = getSettings().deploy;
  if (!url || !token) return null;
  return new DeployClient({ url, token });
}

const NEEDS_SETUP = "Add the deploy server's URL and token first.";

function needClient(): DeployClient {
  const c = client();
  if (!c) throw new Error(NEEDS_SETUP);
  return c;
}

/** Turns transport failures into sentences a non-coder can act on. */
export function deployMessage(e: unknown): string {
  if (e instanceof DeployClientError) {
    if (e.code === "unreachable") return `Can't reach the deploy server. Is it running? (${e.message})`;
    if (e.code === "unauthorized") return "The deploy server rejected the token. Check it in Settings → Deploy.";
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export async function testDeploy(): Promise<DeployTestResult> {
  const c = client();
  if (!c) return { ok: false, error: NEEDS_SETUP };
  try {
    const info = await c.health();
    try {
      const apps = await c.apps();
      return { ok: true, version: info.version, url: c.url, apps: apps.length };
    } catch (e) {
      return { ok: false, url: c.url, error: deployMessage(e) };
    }
  } catch (e) {
    return { ok: false, url: c.url, error: deployMessage(e) };
  }
}

export function deployTargets(root: string): TargetCandidate[] {
  try {
    return resolveTargets(root);
  } catch {
    return [];
  }
}

/** Follow an app's events until it settles, calling `onEvent` for each phase. */
async function untilSettled(c: DeployClient, slug: string, onEvent: (e: DeployEvent) => void): Promise<Deployment> {
  const ctl = new AbortController();
  let settled: Deployment | null = null;
  const poll = setInterval(() => {
    void c
      .app(slug)
      .then((a: Deployment) => {
        if (a.status === "live" || a.status === "failed" || a.status === "stopped") {
          settled = a;
          ctl.abort();
        }
      })
      .catch(() => {});
  }, 2000);
  try {
    await c.events(
      slug,
      (e: DeployEvent) => {
        onEvent(e);
        if (e.phase === "live" || e.phase === "failed") {
          void c
            .app(slug)
            .then((a: Deployment) => {
              settled = a;
              ctl.abort();
            })
            .catch(() => ctl.abort());
        }
      },
      ctl.signal
    );
  } catch {
    /* aborted or the stream dropped; the final fetch below decides */
  } finally {
    clearInterval(poll);
  }
  if (settled) return settled;
  return c.app(slug);
}

/** The configured client, or a sentence saying what's missing. */
export function deployClient(): DeployClient {
  return needClient();
}

export const deployList = () => deployClient().apps();
export const deployGet = (slug: string) => deployClient().app(slug);
export const deployStop = (slug: string) => deployClient().stop(slug);
export const deployRestart = (slug: string) => deployClient().restart(slug);
export const deployRollback = (slug: string) => deployClient().rollback(slug);
export const deployRemove = (slug: string, data?: boolean) => deployClient().remove(slug, { data });
export const deployLogs = (slug: string) => deployClient().logs(slug, 800);

export async function startDeploy(root: string, req: DeployRequest, wait: boolean, onEvent: (e: DeployEvent) => void): Promise<Deployment> {
  const c = needClient();
  const target = req.target;
  const bundle = await packProject({ root, target, env: req.env });
  const { deployment } = await c.deploy(bundle, { force: req.force, name: req.name, env: req.env });
  onEvent({ slug: deployment.slug, phase: "uploading", message: "Uploaded" });
  const watching = untilSettled(c, deployment.slug, onEvent);
  // Don't leak an unhandled rejection when the caller returns immediately.
  watching.catch(() => {});
  if (!wait) return deployment;
  return watching;
}
