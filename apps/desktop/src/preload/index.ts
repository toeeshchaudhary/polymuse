/**
 * Exposes `window.polymuse` (see @polymuse/ide-protocol). Sandboxed preload: only the
 * typed channel surface below crosses into the renderer; no Node APIs leak.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IPC, type PolymuseDesktopApi } from "@polymuse/ide-protocol";

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>;

function on<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]) => cb(...(args as A));
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: PolymuseDesktopApi = {
  platform: process.platform as PolymuseDesktopApi["platform"],
  hostUrl: () => invoke(IPC.hostUrl),

  project: {
    current: () => invoke(IPC.projectCurrent),
    openDialog: () => invoke(IPC.projectOpenDialog),
    open: (root) => invoke(IPC.projectOpen, root),
    close: () => invoke(IPC.projectClose),
    createSample: () => invoke(IPC.projectCreateSample),
    recent: () => invoke(IPC.projectRecent),
    onChanged: (cb) => on(IPC.projectChanged, cb)
  },

  fs: {
    tree: () => invoke(IPC.fsTree),
    read: (p) => invoke(IPC.fsRead, p),
    write: (p, c) => invoke(IPC.fsWrite, p, c),
    createFile: (p, c) => invoke(IPC.fsCreateFile, p, c),
    createDir: (p) => invoke(IPC.fsCreateDir, p),
    rename: (a, b) => invoke(IPC.fsRename, a, b),
    remove: (p) => invoke(IPC.fsRemove, p),
    reveal: (p) => invoke(IPC.fsReveal, p),
    onChange: (cb) => on(IPC.fsChange, cb)
  },

  modules: {
    languages: () => invoke(IPC.modulesLanguages),
    create: (req) => invoke(IPC.modulesCreate, req),
    remove: (name) => invoke(IPC.modulesRemove, name)
  },

  gateways: {
    list: () => invoke(IPC.gwList),
    start: (m) => invoke(IPC.gwStart, m),
    stop: (m) => invoke(IPC.gwStop, m),
    restart: (m) => invoke(IPC.gwRestart, m),
    startAll: () => invoke(IPC.gwStartAll),
    logs: (m) => invoke(IPC.gwLogs, m),
    gg: () => invoke(IPC.gwGg),
    installGg: async (onProgress) => {
      const off = onProgress ? on<[string]>(IPC.gwInstallProgress, onProgress) : () => {};
      try {
        return await invoke(IPC.gwInstallGg);
      } finally {
        off();
      }
    },
    setGgPath: (p) => invoke(IPC.gwSetGgPath, p),
    onState: (cb) => on(IPC.gwState, cb),
    onLog: (cb) => on(IPC.gwLog, cb)
  },

  terminal: {
    create: (opts) => invoke(IPC.ptyCreate, opts),
    write: (id, data) => ipcRenderer.send(IPC.ptyWrite, id, data),
    resize: (id, cols, rows) => ipcRenderer.send(IPC.ptyResize, id, cols, rows),
    kill: (id) => ipcRenderer.send(IPC.ptyKill, id),
    onData: (cb) => on(IPC.ptyData, cb),
    onExit: (cb) => on(IPC.ptyExit, cb)
  },

  muse: {
    settings: () => invoke(IPC.museSettings),
    saveSettings: (patch) => invoke(IPC.museSaveSettings, patch),
    test: () => invoke(IPC.museTest),
    models: (query) => invoke(IPC.museModels, query),
    send: (text, context) => invoke(IPC.museSend, text, context),
    stop: () => ipcRenderer.send(IPC.museStop),
    approve: (id, allow) => ipcRenderer.send(IPC.museApprove, id, allow),
    undoTurn: (turn) => invoke(IPC.museUndo, turn),
    reset: () => invoke(IPC.museReset),
    sessions: () => invoke(IPC.museSessions),
    openSession: (id) => invoke(IPC.museOpenSession, id),
    deleteSession: (id) => invoke(IPC.museDeleteSession, id),
    history: () => invoke(IPC.museHistory),
    onItem: (cb) => on(IPC.museItem, cb),
    onBusy: (cb) => on(IPC.museBusy, cb),
    onOpen: (cb) => on(IPC.museOpen, cb),
    onUsage: (cb) => on(IPC.museUsage, cb),
    diff: (turn) => invoke(IPC.museDiff, turn)
  },

  apps: {
    available: () => invoke(IPC.appsAvailable),
    list: () => invoke(IPC.appsList),
    start: (name, script) => invoke(IPC.appsStart, name, script),
    stop: (name) => invoke(IPC.appsStop, name),
    logs: (name) => invoke(IPC.appsLogs, name),
    install: (name) => invoke(IPC.appsInstall, name),
    create: (name, title) => invoke(IPC.appsCreate, name, title),
    onState: (cb) => on(IPC.appsState, cb),
    onLog: (cb) => on(IPC.appsLog, cb),
    onWorkflowLog: (cb) => on(IPC.workflowApiLog, cb)
  },

  system: {
    invoke: (op, args, ctx) => invoke(IPC.systemInvoke, op, args, ctx)
  },

  workflows: {
    runs: (workflow) => invoke(IPC.workflowsRuns, workflow),
    onRun: (cb) => on(IPC.workflowsRun, cb),
    onWarnings: (cb) => on(IPC.workflowsWarnings, cb),
    database: () => invoke(IPC.workflowsDatabase)
  },

  deploy: {
    settings: () => invoke(IPC.deploySettings),
    saveSettings: (patch) => invoke(IPC.deploySaveSettings, patch),
    test: () => invoke(IPC.deployTest),
    targets: () => invoke(IPC.deployTargets),
    start: (req, wait) => invoke(IPC.deployStart, req, wait),
    list: () => invoke(IPC.deployList),
    get: (slug) => invoke(IPC.deployGet, slug),
    stop: (slug) => invoke(IPC.deployStop, slug),
    restart: (slug) => invoke(IPC.deployRestart, slug),
    rollback: (slug) => invoke(IPC.deployRollback, slug),
    remove: (slug, data) => invoke(IPC.deployRemove, slug, data),
    logs: (slug) => invoke(IPC.deployLogs, slug),
    open: (slug) => invoke(IPC.deployOpen, slug),
    onEvent: (cb) => on(IPC.deployEvent, cb)
  },

  extensions: {
    search: (query, opts) => invoke(IPC.extSearch, query, opts),
    details: (namespace, name, version, targetPlatform) => invoke(IPC.extDetails, namespace, name, version, targetPlatform),
    icon: (url) => invoke(IPC.extIcon, url),
    list: () => invoke(IPC.extList),
    install: (req) => invoke(IPC.extInstall, req),
    installVsix: () => invoke(IPC.extInstallVsix),
    update: (id) => invoke(IPC.extUpdate, id),
    rollback: (id) => invoke(IPC.extRollback, id),
    setEnabled: (id, enabled) => invoke(IPC.extSetEnabled, id, enabled),
    uninstall: (id) => invoke(IPC.extUninstall, id),
    themes: () => invoke(IPC.extThemes),
    snippets: () => invoke(IPC.extSnippets),
    activeTheme: () => invoke(IPC.extActiveTheme),
    setActiveTheme: (id) => invoke(IPC.extSetActiveTheme, id),
    onProgress: (cb) => on(IPC.extProgress, cb),
    onChanged: (cb) => on(IPC.extChanged, cb)
  },
  app: {
    version: () => invoke(IPC.appVersion),
    openExternal: (url) => invoke(IPC.appOpenExternal, url),
    discord: () => invoke(IPC.appDiscord),
    setDiscord: (patch) => invoke(IPC.appSetDiscord, patch),
    activity: (a) => ipcRenderer.send(IPC.appActivity, a)
  }
};

contextBridge.exposeInMainWorld("polymuse", api);
