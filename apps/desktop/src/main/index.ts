/**
 * Polymuse desktop: main process.
 *
 * - Serves the editor build over a private `polymuse://app` scheme (stable origin, CSP).
 * - Embeds the execution host (ws://127.0.0.1:<free port>), allow-listing only that origin.
 * - Owns the open project, one Graftcode Gateway per module, and terminals.
 */
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell, Menu } from "electron";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { IPC, type DeployRequest, type MuseContext, type MuseModelQuery, type ProjectInfo } from "@polymuse/ide-protocol";
import { startHost, type RunningHost } from "@polymuse/execution-host/src/host";
import { Project, copySample } from "./project";
import { AppProcesses, GatewayManager, ProjectRuntime, WorkflowApi, clearServeInfo, languageInfo, writeServeInfo, type ChangeReport } from "@polymuse/runtime";
import type { SystemOp } from "@polymuse/integrations";
import { installGg, locateGg, setGgPath } from "./gg";
import { Terminals } from "./pty";
import { getSettings, rememberProject, updateSettings } from "./settings";
import {
  deployGet,
  deployList,
  deployLogs,
  deployMessage,
  deployRemove,
  deployRestart,
  deployRollback,
  deploySettingsView,
  deployStop,
  deployTargets,
  saveDeploySettings,
  startDeploy,
  testDeploy
} from "./deploy";
import { DiscordPresence } from "./discord";
import { checkPage } from "./page-check";
import { MuseDriver } from "./muse-driver";
import { appTemplate } from "./muse/app-template";
import { ExtensionManager } from "./extensions/manager";
import { fetchDetails, fetchIcon, searchExtensions } from "./extensions/registry";

/**
 * Discord application ID for Rich Presence. Public (not a secret); create one at
 * https://discord.com/developers/applications and upload a Rich Presence art asset named
 * "polymuse". POLYMUSE_DISCORD_CLIENT_ID overrides it.
 */
const DISCORD_CLIENT_ID = "";
import { MuseService } from "./muse/service";
import { apiKeyFor, museSettings, saveMuseSettings } from "./muse/store";
import { listModels } from "./muse/model";

const SCHEME = "polymuse";
const ORIGIN = `${SCHEME}://app`;
const DEV_URL = process.env.POLYMUSE_RENDERER_URL; // e.g. http://127.0.0.1:5173 during development

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }
]);

const resources = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, "..", "..");
const rendererDir = app.isPackaged ? path.join(resources, "renderer") : path.resolve(__dirname, "..", "..", "..", "editor", "dist");
const sampleDir = app.isPackaged ? path.join(resources, "sample") : path.resolve(__dirname, "..", "..", "resources", "sample");

let win: BrowserWindow | null = null;
let host: RunningHost | null = null;
let project: Project | null = null;
let gateways: GatewayManager | null = null;
const terminals = new Terminals(
  (id, data) => win?.webContents.send(IPC.ptyData, id, data),
  (id, code) => win?.webContents.send(IPC.ptyExit, id, code)
);

function send(channel: string, ...args: unknown[]) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

/**
 * Workflows outside the canvas for the open project: the database, secrets and HTTP behind
 * the built-in blocks, HTTP routes, schedules, nested calls and the run history.
 */
let runtime: ProjectRuntime | null = null;

// Workflows as a back end for full-stack apps and routes (see workflow-api.ts).
const workflowApi = new WorkflowApi({ runner: () => runtime?.runner ?? null });

function report(r: ChangeReport) {
  if (r.warnings.length) send(IPC.workflowsWarnings, r.warnings);
}

let apps: AppProcesses | null = null;
let extensions: ExtensionManager | null = null;
function startApps(root: string) {
  apps?.stopAll();
  // Apps reach workflows through the API and may open the same database the data blocks use.
  apps = new AppProcesses(root, () => ({ ...workflowApi.env(), ...(runtime ? { POLYMUSE_DB: runtime.system.dbPath } : {}) }));
  apps.on("state", (s) => send(IPC.appsState, s));
  apps.on("log", (l) => send(IPC.appsLog, l));
}

async function openProject(root: string): Promise<ProjectInfo> {
  const next = Project.open(root);
  startApps(next.root);
  if (gateways) await gateways.disposeAll();
  project?.close();
  project = next;
  rememberProject(next.root);
  gateways = new GatewayManager(next, () => locateGg());
  gateways.on("state", (s) => send(IPC.gwState, s));
  gateways.on("log", (l) => send(IPC.gwLog, l));
  if (runtime) {
    clearServeInfo(runtime.root);
    runtime.close();
  }
  runtime = new ProjectRuntime({
    project: next,
    gateways: () => gateways,
    env: () => process.env,
    onEvent: (e, workflow) => {
      if (e.type === "log") send(IPC.workflowApiLog, { ...e, message: `[${workflow}] ${e.message}` });
    },
    onRun: (record) => send(IPC.workflowsRun, record)
  });
  report(runtime.start());
  if (workflowApi.url) writeServeInfo(next.root, { url: workflowApi.url, token: workflowApi.token, by: "Polymuse desktop" });
  next.on("change", (paths: string[]) => {
    send(IPC.fsChange, { kind: "changed", paths });
    if (runtime) report(runtime.filesChanged(paths));
  });
  next.on("manifest", () => send(IPC.projectChanged, next.info()));
  send(IPC.projectChanged, next.info());
  discord.projectOpened();
  // Bring every module up; failures surface per module in the Services panel.
  void gateways.startAll();
  return next.info();
}

async function closeProject(): Promise<void> {
  if (!project) return;
  muse.stop();
  terminals.killAll();
  apps?.stopAll();
  apps = null;
  await gateways?.disposeAll();
  if (runtime) {
    clearServeInfo(runtime.root);
    runtime.close();
    runtime = null;
  }
  project.close();
  project = null;
  gateways = null;
  // Next launch starts on the Welcome screen too.
  updateSettings({ lastProject: null });
  send(IPC.projectChanged, null);
  discord.refresh();
}

const discordId = () => process.env.POLYMUSE_DISCORD_CLIENT_ID || DISCORD_CLIENT_ID || null;
const discord = new DiscordPresence({
  clientId: discordId,
  enabled: () => getSettings().discord.enabled,
  showNames: () => getSettings().discord.showNames,
  project: () => (project ? { name: project.manifest.name, languages: project.manifest.modules.map((m) => m.language) } : null),
  museBusy: () => muse.history().busy
});
const discordSettings = () => ({ ...getSettings().discord, available: !!discordId() });

const muse = new MuseService({
  project: () => project,
  gateways: () => gateways,
  openProject: (root) => openProject(root),
  projectsDir: () => path.join(app.getPath("documents"), "Polymuse"),
  apps: () => apps,
  checkPage: (url, opts) => checkPage(url, opts),
  workflowContracts: () => workflowApi.contracts(),
  runtime: () => runtime,
  deployReady: () => {
    const s = deploySettingsView();
    return { configured: Boolean(s.url && s.hasToken), url: s.url };
  },
  deploy: (req) => {
    const p = requireProject();
    return startDeploy(p.root, req, true, (e) => send(IPC.deployEvent, e));
  },
  emitItem: (item) => {
    send(IPC.museItem, item);
    driver?.onItem(item);
  },
  emitBusy: (busy) => {
    send(IPC.museBusy, busy);
    discord.refresh();
  },
  emitOpen: (target) => send(IPC.museOpen, target),
  emitUsage: (usage) => send(IPC.museUsage, usage),
  sessionsDir: () => path.join(app.getPath("userData"), "muse-sessions")
});

const driver = MuseDriver.fromEnv(muse);

function requireProject(): Project {
  if (!project) throw new Error("No project is open");
  return project;
}

function handle(channel: string, fn: (...args: never[]) => unknown) {
  ipcMain.handle(channel, async (_e, ...args) => fn(...(args as never[])));
}

function registerIpc() {
  handle(IPC.hostUrl, () => host?.url ?? "");
  handle(IPC.appVersion, () => app.getVersion());
  handle(IPC.appDiscord, () => discordSettings());
  const needApps = () => {
    if (!apps) throw new Error("Open a project first.");
    return apps;
  };
  handle(IPC.appsAvailable, () => apps?.available() ?? []);
  handle(IPC.appsList, () => apps?.list() ?? []);
  handle(IPC.appsStart, (name: string, script?: string) => needApps().start(String(name), script ? String(script) : "dev"));
  handle(IPC.appsStop, (name: string) => needApps().stop(String(name)));
  handle(IPC.appsCreate, (name: string, title?: string) => {
    const a = needApps();
    const dir = a.dir(String(name));
    if (existsSync(dir) && readdirSync(dir).length) throw new Error(`apps/${name} already exists.`);
    for (const [rel, content] of Object.entries(appTemplate(String(name), String(title || name)))) {
      const abs = path.join(dir, rel);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, content);
    }
    return String(name);
  });
  handle(IPC.appsInstall, (name: string) => needApps().install(String(name)));
  handle(IPC.appsLogs, (name: string) => apps?.logs(String(name), 2000) ?? []);
  // Built-in blocks the canvas runs that need the database, network, secrets or other workflows.
  handle(IPC.systemInvoke, (op: string, args: Record<string, unknown>, ctx: { runId: string; nodeId: string }) => {
    if (!runtime) throw new Error("Open a project first.");
    return runtime.system.bridge(0).call(String(op) as SystemOp, (args ?? {}) as never, { runId: String(ctx?.runId ?? "-"), nodeId: String(ctx?.nodeId ?? "-") });
  });
  handle(IPC.workflowsRuns, (workflow?: string) => runtime?.runner.recentRuns(workflow ? String(workflow) : undefined) ?? []);
  handle(IPC.workflowsDatabase, () => runtime?.system.describe() ?? []);
  // Deploy
  handle(IPC.deploySettings, () => deploySettingsView());
  handle(IPC.deploySaveSettings, (patch: { url?: string; token?: string }) => saveDeploySettings(patch));
  handle(IPC.deployTest, () => testDeploy());
  handle(IPC.deployTargets, () => (project ? deployTargets(project.root) : []));
  const deployOr = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      throw new Error(deployMessage(e));
    }
  };
  handle(IPC.deployStart, (req: DeployRequest, wait?: boolean) =>
    deployOr(() => startDeploy(requireProject().root, req, Boolean(wait), (e) => send(IPC.deployEvent, e)))
  );
  handle(IPC.deployList, () => deployOr(deployList));
  handle(IPC.deployGet, (slug: string) => deployOr(() => deployGet(String(slug))));
  handle(IPC.deployStop, (slug: string) => deployOr(() => deployStop(String(slug))));
  handle(IPC.deployRestart, (slug: string) => deployOr(() => deployRestart(String(slug))));
  handle(IPC.deployRollback, (slug: string) => deployOr(() => deployRollback(String(slug))));
  handle(IPC.deployRemove, (slug: string, data?: boolean) => deployOr(() => deployRemove(String(slug), Boolean(data))));
  handle(IPC.deployLogs, (slug: string) => deployOr(() => deployLogs(String(slug))));
  handle(IPC.deployOpen, async (slug: string) => {
    const a = await deployOr(() => deployGet(String(slug)));
    return shell.openExternal(a.url);
  });
  handle(IPC.appSetDiscord, (patch: { enabled?: boolean; showNames?: boolean }) => {
    const cur = getSettings().discord;
    updateSettings({
      discord: {
        enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
        showNames: typeof patch.showNames === "boolean" ? patch.showNames : cur.showNames
      }
    });
    discord.refresh();
    return discordSettings();
  });
  ipcMain.on(IPC.appActivity, (_e, a) => discord.setActivity(a));
  handle(IPC.appOpenExternal, (url: string) => {
    if (!/^https?:\/\//.test(url)) throw new Error("Only web links can be opened");
    return shell.openExternal(url);
  });

  const needExtensions = () => {
    if (!extensions) throw new Error("Extensions are not ready yet.");
    return extensions;
  };
  handle(IPC.extSearch, (query: string, opts?: never) => searchExtensions(String(query ?? ""), opts));
  handle(IPC.extDetails, (namespace: string, name: string, version?: string, targetPlatform?: string) =>
    fetchDetails(String(namespace), String(name), version ? String(version) : undefined, targetPlatform ? String(targetPlatform) : undefined)
  );
  handle(IPC.extIcon, (url?: string) => fetchIcon(typeof url === "string" ? url : undefined));
  handle(IPC.extList, () => needExtensions().list());
  handle(IPC.extInstall, (req: never) => needExtensions().install(req));
  handle(IPC.extInstallVsix, () => needExtensions().installVsix());
  handle(IPC.extUpdate, (id: string) => needExtensions().update(String(id)));
  handle(IPC.extRollback, (id: string) => needExtensions().rollback(String(id)));
  handle(IPC.extSetEnabled, (id: string, enabled: boolean) => needExtensions().setEnabled(String(id), !!enabled));
  handle(IPC.extUninstall, async (id: string) => {
    await needExtensions().uninstall(String(id));
  });
  handle(IPC.extThemes, () => needExtensions().themes());
  handle(IPC.extSnippets, () => needExtensions().snippets());
  handle(IPC.extActiveTheme, () => needExtensions().activeTheme());
  handle(IPC.extSetActiveTheme, async (id: string | null) => {
    await needExtensions().setActiveTheme(id ? String(id) : null);
  });

  handle(IPC.projectCurrent, () => project?.info() ?? null);
  handle(IPC.projectRecent, () => getSettings().recentProjects.filter((p) => existsSync(p)));
  handle(IPC.projectOpen, (root: string) => openProject(root));
  handle(IPC.projectClose, () => closeProject());
  handle(IPC.projectOpenDialog, async () => {
    const r = await dialog.showOpenDialog(win!, { title: "Open or create a Polymuse project", properties: ["openDirectory", "createDirectory"] });
    return r.canceled || !r.filePaths[0] ? null : openProject(r.filePaths[0]);
  });
  handle(IPC.projectCreateSample, async () => {
    const base = path.join(app.getPath("documents"), "Polymuse");
    mkdirSync(base, { recursive: true });
    let dest = path.join(base, "Sample");
    for (let i = 2; existsSync(dest); i++) dest = path.join(base, `Sample ${i}`);
    copySample(sampleDir, dest);
    return openProject(dest);
  });

  handle(IPC.fsTree, () => requireProject().tree());
  handle(IPC.fsRead, (p: string) => requireProject().read(p));
  handle(IPC.fsWrite, (p: string, c: string) => requireProject().write(p, c));
  handle(IPC.fsCreateFile, (p: string, c?: string) => requireProject().createFile(p, c));
  handle(IPC.fsCreateDir, (p: string) => requireProject().createDir(p));
  handle(IPC.fsRename, (a: string, b: string) => requireProject().rename(a, b));
  handle(IPC.fsRemove, (p: string) => requireProject().remove(p));
  handle(IPC.fsReveal, (p: string) => requireProject().reveal(p));

  handle(IPC.modulesLanguages, () => languageInfo());
  handle(IPC.modulesCreate, async (req: { name: string; language: never }) => {
    const m = requireProject().createModule(req);
    void gateways?.start(m.name);
    return m;
  });
  handle(IPC.modulesRemove, async (name: string) => {
    await gateways?.stop(name);
    await requireProject().removeModule(name);
  });

  handle(IPC.gwList, () => gateways?.list() ?? []);
  handle(IPC.gwStart, (n: string) => gateways?.start(n));
  handle(IPC.gwStop, (n: string) => gateways?.stop(n));
  handle(IPC.gwRestart, (n: string) => gateways?.restart(n));
  handle(IPC.gwStartAll, () => gateways?.startAll());
  handle(IPC.gwLogs, (n: string) => gateways?.logs(n) ?? []);
  handle(IPC.gwGg, () => locateGg());
  handle(IPC.gwSetGgPath, (p: string | null) => setGgPath(p));
  handle(IPC.gwInstallGg, async () => {
    const info = await installGg((msg) => send(IPC.gwInstallProgress, msg));
    void gateways?.startAll();
    return info;
  });

  handle(IPC.ptyCreate, (opts: { cols: number; rows: number; cwd?: string }) =>
    terminals.create({ ...opts, cwd: opts.cwd ? requireProject().resolve(opts.cwd) : project?.root ?? os.homedir() })
  );
  handle(IPC.museSettings, () => museSettings());
  handle(IPC.museSaveSettings, (patch: never) => saveMuseSettings(patch));
  handle(IPC.museTest, () => muse.test());
  handle(IPC.museModels, async (query: MuseModelQuery) => {
    const key = query.apiKey?.trim() || (query.preset ? await apiKeyFor(query.preset) : undefined);
    const result = await listModels(query.baseUrl, key);
    return { ok: result.models.length > 0, ...result };
  });
  handle(IPC.museSend, (text: string, context?: MuseContext) => muse.send(text, context));
  handle(IPC.museUndo, (turn: string) => muse.undoTurn(turn));
  handle(IPC.museReset, () => muse.reset());
  handle(IPC.museSessions, () => muse.sessions());
  handle(IPC.museOpenSession, (id: string) => muse.openSession(id));
  handle(IPC.museDeleteSession, (id: string) => muse.deleteSession(id));
  handle(IPC.museHistory, () => muse.history());
  handle(IPC.museDiff, (turn: string) => muse.diff(turn));
  ipcMain.on(IPC.museStop, () => muse.stop());
  ipcMain.on(IPC.museApprove, (_e, id: string, allow: boolean) => muse.approve(id, allow));
  ipcMain.on(IPC.ptyWrite, (_e, id: number, data: string) => terminals.write(id, data));
  ipcMain.on(IPC.ptyResize, (_e, id: number, cols: number, rows: number) => terminals.resize(id, cols, rows));
  ipcMain.on(IPC.ptyKill, (_e, id: number) => terminals.kill(id));
}

function serveRenderer() {
  protocol.handle(SCHEME, (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (!rel || !path.extname(rel)) rel = "index.html";
    const file = path.resolve(rendererDir, rel);
    if (!file.startsWith(rendererDir)) return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: "#181818",
    title: "Polymuse",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    titleBarOverlay: process.platform === "darwin" ? undefined : { color: "#1f1f1f", symbolColor: "#cccccc", height: 34 },
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.once("ready-to-show", () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(ORIGIN) && !(DEV_URL && url.startsWith(DEV_URL))) e.preventDefault();
  });
  await win.loadURL(DEV_URL ?? `${ORIGIN}/index.html`);
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  serveRenderer();
  const origins = [ORIGIN];
  if (DEV_URL) origins.push(new URL(DEV_URL).origin);
  host = await startHost({
    port: 0,
    allowedOrigins: origins,
    allowedHosts: ["localhost", "127.0.0.1", "::1", "[::1]"],
    appDir: app.getPath("userData"),
    log: (m) => console.log(`[host] ${m}`)
  });
  extensions = new ExtensionManager({
    root: path.join(app.getPath("userData"), "extensions"),
    pickVsix: async () => {
      const r = await dialog.showOpenDialog(win!, {
        title: "Install an extension package",
        filters: [{ name: "VSIX package", extensions: ["vsix"] }],
        properties: ["openFile"]
      });
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
    },
    onProgress: (e) => send(IPC.extProgress, e),
    onChanged: (list) => send(IPC.extChanged, list)
  });
  try {
    await extensions.init();
  } catch (e) {
    console.warn("extensions init failed", e);
  }
  registerIpc();
  await workflowApi.start();
  if (runtime) writeServeInfo(runtime.root, { url: workflowApi.url, token: workflowApi.token, by: "Polymuse desktop" });
  discord.refresh();

  const last = getSettings().lastProject;
  if (last && existsSync(last)) {
    try {
      await openProject(last);
    } catch (e) {
      console.warn("could not reopen", last, e);
    }
  }
  if (!existsSync(rendererDir) && !DEV_URL) {
    dialog.showErrorBox("Polymuse", `The editor build is missing at ${rendererDir}. Run: bun run --filter @polymuse/editor build`);
  }
  await createWindow();
  if (driver) {
    // Scripted runs must not be throttled when the window is behind others.
    win?.webContents.setBackgroundThrottling(false);
    void driver.run({
      openProject: (root) => openProject(root),
      open: (target) => send(IPC.museOpen, target),
      capture: async (file) => {
        if (!win) return;
        if (win.getSize()[0] < 1400) win.setSize(1600, 1000);
        win.show();
        win.focus();
        writeFileSync(file, (await win.webContents.capturePage()).toPNG());
      },
      scroll: async (y) => {
        await win?.webContents.executeJavaScript(
          `(() => { const els = [...document.querySelectorAll("*")].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)); els.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight); if (els[0]) els[0].scrollTop = ${Number(y)}; })()`
        );
      },
      quit: () => app.quit()
    });
  }
});

let quitting = false;
app.on("before-quit", (e) => {
  if (quitting) return;
  e.preventDefault();
  quitting = true;
  terminals.killAll();
  muse.stop();
  apps?.stopAll();
  if (runtime) {
    clearServeInfo(runtime.root);
    runtime.close();
  }
  workflowApi.close();
  discord.disconnect(true);
  void Promise.all([gateways?.disposeAll(), host?.close()]).finally(() => app.quit());
});

app.on("window-all-closed", () => app.quit());
