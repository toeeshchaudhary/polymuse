/**
 * The contract between the Polymuse desktop main process and the editor renderer.
 * The preload script exposes an object of type `PolymuseDesktopApi` as `window.polymuse`;
 * in a plain browser it is absent and the editor runs in web mode.
 */

export * from "./muse-providers";

/** Graftcode Gateway `--runtime` values Polymuse knows how to scaffold and build. */
export type GatewayRuntime = "python" | "nodejs" | "jvm" | "netcore" | "php" | "ruby";

export type ModuleLanguage = "python" | "typescript" | "javascript" | "java" | "csharp" | "php" | "ruby";

export interface LanguageInfo {
  id: ModuleLanguage;
  label: string;
  runtime: GatewayRuntime;
  /** File extension of source files, without the dot. */
  extension: string;
  /** Verified end to end against real Graftcode Gateway 1.5.2. */
  verified: boolean;
  /** Whether the toolchain this language needs was found on this machine. */
  available: boolean;
  /** What was found, or what is missing and how to get it. */
  detail: string;
}

export interface ModuleManifest {
  name: string;
  /** Project-relative POSIX path of the module folder. */
  dir: string;
  language: ModuleLanguage;
  /** Module-relative path of the main source file (what "Open" shows). */
  entry: string;
  /** Optional class name the template created; informational. */
  className?: string;
}

export interface ProjectManifest {
  name: string;
  version: 1;
  modules: ModuleManifest[];
}

export interface DiscordSettings {
  enabled: boolean;
  /** Off by default: the status never names projects, workflows or files unless this is on. */
  showNames: boolean;
  /** False when the build has no Discord application ID, so presence can't work. */
  available: boolean;
}

export interface AppActivity {
  view: "welcome" | "workflow" | "code" | "app";
  workflow: string | null;
  file: string | null;
  running: boolean;
}

export interface ProjectInfo {
  /** Absolute path of the project folder. */
  root: string;
  manifest: ProjectManifest;
}

export interface FileNode {
  name: string;
  /** Project-relative POSIX path. */
  path: string;
  type: "file" | "dir";
  children?: FileNode[];
}

export type GatewayStatus = "stopped" | "building" | "starting" | "running" | "restarting" | "failed";

export interface GatewayState {
  module: string;
  language: ModuleLanguage;
  status: GatewayStatus;
  /** MCP endpoint (Gateway `--httpPort`). Stable for the session. */
  mcpUrl: string;
  ports: { ws: number; http: number };
  pid?: number;
  /** Last failure, human-readable, with the recovery when known. */
  error?: string;
  /** Epoch ms of the last status change. */
  since: number;
  /** Increments every time the Gateway becomes ready; the renderer re-discovers on change. */
  generation: number;
}

export interface GatewayLogLine {
  module: string;
  stream: "stdout" | "stderr" | "system";
  text: string;
  at: number;
}

export interface GgInfo {
  /** Absolute path of the gg executable, when found. */
  path?: string;
  version?: string;
  source: "settings" | "env" | "path" | "managed" | "tools" | "none";
}

export type FsChange = { kind: "changed"; paths: string[] };

/* ---------- Workflows run outside the canvas (apps, routes, schedules, Muse) ---------- */

export type WorkflowRunSource = "api" | "route" | "schedule" | "muse" | "call" | "cli";

/** One node's result in a recorded run (secrets hidden, large values trimmed). */
export interface WorkflowRunNodeResult {
  nodeId: string;
  runId: string;
  status: "pending" | "ready" | "running" | "success" | "failed" | "blocked" | "cancelled" | "skipped";
  output?: unknown;
  resolvedInputs?: Record<string, unknown>;
  error?: { code: string; message: string; details?: unknown };
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  attempts?: number;
}

/** A finished run the editor can lay over the canvas. */
export interface WorkflowRunRecord {
  id: string;
  workflow: string;
  source: WorkflowRunSource;
  at: string;
  status: string;
  durationMs: number;
  /** e.g. "POST /api/orders" or "every 5m". */
  trigger?: string;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  errors: { node: string; message: string }[];
  results: WorkflowRunNodeResult[];
}

/** A table in the project database. */
export interface DatabaseTable {
  table: string;
  columns: { name: string; type: string; pk: boolean }[];
  rows: number;
}

/** What the user is looking at when they message Muse, so "change this block" means something. */
export interface MuseContext {
  /** Project-relative path of the workflow open on the canvas. */
  workflow?: string | null;
  /** Nodes selected on the canvas. */
  selected?: { id: string; label?: string; functionId: string }[];
}


export interface NewModuleRequest {
  name: string;
  language: ModuleLanguage;
}

/* ---------- Deploy (self-hosted polymuse-deploy server) ---------- */

export type DeployTargetKind = "app" | "workflow";

export interface DeployTarget {
  kind: DeployTargetKind;
  /** App folder name (apps/<name>) or workflow name. */
  name: string;
}

export type DeploymentStatus = "queued" | "building" | "starting" | "live" | "stopped" | "failed";

export type DeployPhase =
  | "packing"
  | "uploading"
  | "queued"
  | "building"
  | "packaging"
  | "starting"
  | "routing"
  | "verifying"
  | "live"
  | "failed"
  | "stopped";

/** A stable, translatable failure. The server always sends one of these codes. */
export type DeployErrorCode =
  | "unreachable"
  | "unauthorized"
  | "not_found"
  | "bundle_invalid"
  | "bundle_too_large"
  | "npm_install_failed"
  | "module_build_failed"
  | "app_build_failed"
  | "tsc_error"
  | "runtime_missing"
  | "app_start_failed"
  | "health_timeout"
  | "internal";

export interface DeployError {
  code: DeployErrorCode;
  message: string;
  /** Project-relative file, when a compiler pointed at one. */
  file?: string;
  line?: number;
  /** Last lines of build output, for "Details". */
  log?: string;
}

export interface DeployEvent {
  slug: string;
  phase: DeployPhase;
  message: string;
  /** 0–100 when the phase can measure itself, omitted otherwise. */
  progress?: number;
  error?: DeployError;
}

export interface ReleaseInfo {
  hash: string;
  createdAt: string;
  bytes: number;
}

export interface Deployment {
  slug: string;
  target: DeployTarget;
  status: DeploymentStatus;
  phase: DeployPhase;
  /** The public URL, e.g. http://invoice.localhost:8787 */
  url: string;
  hash: string;
  createdAt: string;
  updatedAt: string;
  /** Last 5 releases, newest first. */
  releases: ReleaseInfo[];
  error?: DeployError;
  /** False while the build is still going. */
  ready: boolean;
}

export interface ServerInfo {
  ok: boolean;
  version: string;
  /** e.g. "toeesh.gay", or empty for *.localhost URLs. */
  domain: string;
  scheme: string;
  apps: number;
  /** Toolchains found in the container: python, nodejs, jvm, … */
  runtimes: string[];
}

/** One buildable target found in a project. */
export interface TargetCandidate {
  kind: DeployTargetKind;
  name: string;
  /** Extra detail for a picker, e.g. "React + Express". */
  detail?: string;
}

/** Settings as the renderer sees them: the token itself never crosses the IPC boundary. */
export interface DeploySettings {
  url: string;
  hasToken: boolean;
  /** Last four characters of the saved token, for a "which token is this" hint. */
  tokenHint?: string;
}

export interface DeploySettingsPatch {
  url?: string;
  /** Empty string clears the saved token. */
  token?: string;
}

export interface DeployRequest {
  target: DeployTarget;
  /** Override the subdomain (defaults to the target name). */
  name?: string;
  env?: Record<string, string>;
  /** Rebuild even when this exact source is already deployed. */
  force?: boolean;
}

export interface DeployTestResult {
  ok: boolean;
  version?: string;
  url?: string;
  apps?: number;
  error?: string;
}


/* ---------- Muse (built-in coding agent) ---------- */

export type MuseAutonomy = "ask" | "auto";

export interface MuseCustomProvider {
  /** Stable id the settings refer to; "custom:<uuid>". */
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  /** Local endpoints need no key. */
  keyless?: boolean;
}

export interface MuseSettings {
  /** Provider id (a built-in preset id or a custom provider id). */
  preset: string;
  /** OpenAI-compatible base URL, e.g. https://api.deepseek.com/v1 */
  baseUrl: string;
  model: string;
  /** Providers the user added in the selection menu. */
  customProviders: MuseCustomProvider[];
  /** Ids of providers that have a stored key. */
  savedKeys: string[];
  /** Whether an API key is stored for the selected provider (the key itself never reaches the renderer). */
  hasKey: boolean;
  /** Last four characters of the stored key, for display. */
  keyHint?: string;
  /** ask: every file write needs approval. auto: writes inside the project are free; deletes and commands ask. */
  autonomy: MuseAutonomy;
  /** Model calls allowed in one message before Muse pauses and asks to continue. */
  maxSteps: number;
  /** Prompt+completion tokens one message may spend before Muse pauses (protects credits). */
  turnTokenBudget: number;
}

/** A saved Muse conversation, for the History list. */
export interface MuseSessionSummary {
  id: string;
  title: string;
  /** Project folder the conversation was in, if any. */
  project: string | null;
  updatedAt: string;
  messages: number;
}

export interface MuseSettingsPatch {
  maxSteps?: number;
  turnTokenBudget?: number;
  preset?: string;
  baseUrl?: string;
  model?: string;
  autonomy?: MuseAutonomy;
  /** Replaces the custom-provider list. */
  customProviders?: MuseCustomProvider[];
  /** A new key for the selected (or patched) provider; "" clears it. Omit to keep the current one. */
  apiKey?: string;
}

/** Input for listing a provider's models from `GET /models`. */
export interface MuseModelQuery {
  baseUrl: string;
  /** Provider id, used to find a stored key when `apiKey` is absent. */
  preset?: string;
  /** A key the user typed but has not saved yet. */
  apiKey?: string;
}

export interface MuseModelList {
  ok: boolean;
  models: string[];
  detail: string;
}

/** One function call Muse made, with real values, so the panel can show tables, charts and plots. */
export interface MuseCall {
  module: string;
  fn: string;
  args: Record<string, unknown>;
  /** Absent when the call failed or the result was too large to send to the window. */
  result?: unknown;
}

export type MuseItem =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "assistant"; text: string; streaming: boolean }
  | { id: string; kind: "tool"; name: string; title: string; status: "running" | "ok" | "error"; detail?: string; call?: MuseCall }
  | { id: string; kind: "approval"; message: string; status: "pending" | "allowed" | "denied" }
  | { id: string; kind: "changes"; turn: string; files: string[]; undone: boolean }
  | { id: string; kind: "error"; text: string };

/** Something Muse wants the editor to show (a workflow on the canvas, a file in an editor tab). */
export interface MuseOpenTarget {
  /** "preview": a running full-stack app; `path` is the app name, `url` where to point the preview. */
  kind: "workflow" | "file" | "preview";
  /** Project-relative path (for "preview": the app name). */
  path: string;
  url?: string;
  /** For a workflow: show it as an app (form + results) and run it. */
  app?: boolean;
}

/** A full-stack app's dev server (apps/<name>/ in the project), run by Polymuse. */
export interface AppProcState {
  app: string;
  script: string;
  status: "starting" | "running" | "exited" | "crashed" | "stopped";
  port: number;
  /** Where it serves, once known. */
  url: string | null;
  pid: number | null;
  exitCode: number | null;
  startedAt: number;
}

/** One file a turn changed: its content before and after (null = did not exist). */
export interface MuseDiffFile {
  path: string;
  before: string | null;
  after: string | null;
}

/** Token use for the current conversation. `estimated` is true when the provider did not report usage. */
export interface MuseUsage {
  promptTokens: number;
  completionTokens: number;
  estimated: boolean;
}

export interface MuseTestResult {
  ok: boolean;
  /** What happened, in plain words (e.g. "deepseek-chat answered and called a tool"). */
  detail: string;
}

/* ---------- Extensions (Open VSX) ---------- */

/** Where an installed package came from. */
export type ExtensionSource = "registry" | "vsix";

/** A kind of contribution a package declares, as far as Polymuse looks at it. */
export type ExtensionFeatureKind = "themes" | "snippets" | "commands" | "languages" | "grammars" | "other";

/**
 * - supported: declarative contributions Polymuse activates (themes, snippets) and no code entry point.
 * - partial: declarative contributions plus code, or code only (installed, but code won't run yet).
 * - unsupported: nothing Polymuse can activate.
 * - unknown: not inspected yet (a catalog search result).
 */
export type ExtensionCompatibility = "supported" | "partial" | "unsupported" | "unknown";

export interface ExtensionFeature {
  kind: ExtensionFeatureKind;
  /** Human label, e.g. "3 color themes" or "Python snippets". */
  label: string;
  /** True when Polymuse activates it without an extension host. */
  declarative: boolean;
}

export interface ExtensionSummary {
  /** namespace.name */
  id: string;
  namespace: string;
  name: string;
  displayName: string;
  publisher: string;
  version: string;
  targetPlatform?: string;
  description: string;
  downloadCount: number;
  averageRating?: number;
  reviewCount?: number;
  timestamp?: string;
  iconUrl?: string;
  verified?: boolean;
  deprecated?: boolean;
  features: ExtensionFeature[];
  compatibility: ExtensionCompatibility;
  /** Present when the package is installed. */
  installedVersion?: string;
  installed?: boolean;
  enabled?: boolean;
  updateAvailable?: boolean;
}

export interface ExtensionVersion {
  version: string;
  targetPlatform?: string;
  timestamp?: string;
  engines?: Record<string, string>;
  downloadUrl?: string;
  /** URL of the registry digest file, when the registry publishes one. */
  sha256Url?: string;
}

export interface ExtensionSearchOptions {
  size?: number;
  offset?: number;
  /** "relevance" (default), "downloadCount", "averageRating", "timestamp", "name". */
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface ExtensionSearchResult {
  extensions: ExtensionSummary[];
  total: number;
  offset: number;
  /** True when the registry rate-limited this request; the UI should show a retry. */
  rateLimited?: boolean;
}

export interface ExtensionDetails extends ExtensionSummary {
  versions: ExtensionVersion[];
  categories: string[];
  tags: string[];
  license?: string;
  repository?: string;
  homepage?: string;
  bugs?: string;
  changelogUrl?: string;
  readmeUrl?: string;
  /** README text fetched in the main process (untrusted; render as text). */
  readme?: string;
  engineRange?: string;
  activationEvents: string[];
  dependencies: string[];
  contributionIds: string[];
  compatibilityDetail: string;
}

export interface ExtensionInstallRequest {
  namespace: string;
  name: string;
  /** Defaults to the newest stable universal release. */
  version?: string;
  targetPlatform?: string;
}

export interface InstalledExtension {
  id: string;
  namespace: string;
  name: string;
  displayName: string;
  description: string;
  publisher: string;
  version: string;
  targetPlatform: string;
  source: ExtensionSource;
  /** sha256 of the original VSIX, when the registry supplied one. */
  digest: string | null;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
  /** Version this package was updated from, while its directory is still on disk. */
  previousVersion: string | null;
  features: ExtensionFeature[];
  compatibility: ExtensionCompatibility;
  compatibilityDetail: string;
  iconUrl?: string;
  /** Where a local VSIX came from (path), for display. */
  origin?: string;
}

export interface ExtensionThemeToken {
  scope?: string | string[];
  settings: { foreground?: string; background?: string; fontStyle?: string };
}

/** A theme package contribution, resolved and mapped for Monaco and the Polymuse shell. */
export interface ExtensionTheme {
  /** packageId/themeId, e.g. "GitHub.github-vscode-theme/github-dark" */
  id: string;
  packageId: string;
  packageName: string;
  themeId: string;
  label: string;
  uiTheme: "vs-dark" | "vs" | "hc-black" | "hc-light";
  colors: Record<string, string>;
  tokenColors: ExtensionThemeToken[];
  /** CSS custom properties for the Polymuse shell and canvas. */
  cssVars: Record<string, string>;
}

export interface ExtensionSnippet {
  name: string;
  prefix: string[];
  body: string[];
  description?: string;
  scope?: string;
}

export interface ExtensionSnippetSet {
  /** packageId/language/index */
  id: string;
  packageId: string;
  packageName: string;
  /** VS Code language id, or "global". */
  language: string;
  snippets: ExtensionSnippet[];
}

export type ExtensionProgressPhase = "download" | "verify" | "extract" | "install" | "remove" | "done" | "error";

export interface ExtensionProgress {
  /** namespace.name, or the VSIX file name while it is being read. */
  id: string;
  phase: ExtensionProgressPhase;
  received?: number;
  total?: number;
  message: string;
}

export interface PolymuseDesktopApi {
  readonly platform: "win32" | "darwin" | "linux";
  /** ws:// URL of the execution host embedded in the main process. */
  hostUrl(): Promise<string>;

  project: {
    current(): Promise<ProjectInfo | null>;
    /** Shows a folder picker; opens (or initialises) the chosen folder. */
    openDialog(): Promise<ProjectInfo | null>;
    open(root: string): Promise<ProjectInfo>;
    /** Creates the bundled sample project (Python + TypeScript + workflow) and opens it. */
    createSample(): Promise<ProjectInfo>;
    recent(): Promise<string[]>;
    /** Saves nothing itself; stops the project's Gateways and returns to the Welcome screen. */
    close(): Promise<void>;
    onChanged(cb: (project: ProjectInfo | null) => void): () => void;
  };

  fs: {
    tree(): Promise<FileNode[]>;
    read(path: string): Promise<string>;
    write(path: string, content: string): Promise<void>;
    createFile(path: string, content?: string): Promise<void>;
    createDir(path: string): Promise<void>;
    rename(from: string, to: string): Promise<void>;
    /** Moves to the OS trash. */
    remove(path: string): Promise<void>;
    reveal(path: string): Promise<void>;
    onChange(cb: (e: FsChange) => void): () => void;
  };

  modules: {
    languages(): Promise<LanguageInfo[]>;
    create(req: NewModuleRequest): Promise<ModuleManifest>;
    remove(name: string): Promise<void>;
  };

  gateways: {
    list(): Promise<GatewayState[]>;
    start(module: string): Promise<void>;
    stop(module: string): Promise<void>;
    restart(module: string): Promise<void>;
    startAll(): Promise<void>;
    logs(module: string): Promise<GatewayLogLine[]>;
    gg(): Promise<GgInfo>;
    /** Downloads the latest Graftcode Gateway release into the app's data folder. */
    installGg(onProgress?: (message: string) => void): Promise<GgInfo>;
    setGgPath(path: string | null): Promise<GgInfo>;
    onState(cb: (s: GatewayState) => void): () => void;
    onLog(cb: (l: GatewayLogLine) => void): () => void;
  };

  terminal: {
    create(opts: { cols: number; rows: number; cwd?: string }): Promise<number>;
    write(id: number, data: string): void;
    resize(id: number, cols: number, rows: number): void;
    kill(id: number): void;
    onData(cb: (id: number, data: string) => void): () => void;
    onExit(cb: (id: number, code: number) => void): () => void;
  };

  muse: {
    settings(): Promise<MuseSettings>;
    saveSettings(patch: MuseSettingsPatch): Promise<MuseSettings>;
    /** One request with a dummy tool: checks the endpoint, key, model and tool calling. */
    test(): Promise<MuseTestResult>;
    /** Lists the models an endpoint advertises (GET /models). Never throws. */
    models(query: MuseModelQuery): Promise<MuseModelList>;
    /** Starts a turn; resolves when the turn ends. Works with no project open (Muse can create one). */
    send(text: string, context?: MuseContext): Promise<void>;
    stop(): void;
    approve(id: string, allow: boolean): void;
    /** Restores every file the turn changed to its state before the turn. */
    undoTurn(turn: string): Promise<void>;
    /** Starts a new conversation; the current one stays in History. */
    reset(): Promise<void>;
    /** Saved conversations, newest first. */
    sessions(): Promise<MuseSessionSummary[]>;
    /** Switches to a saved conversation (Muse picks up where it left off). */
    openSession(id: string): Promise<void>;
    deleteSession(id: string): Promise<void>;
    /** Before/after content of every file a changes turn touched. */
    diff(turn: string): Promise<MuseDiffFile[]>;
    history(): Promise<{ items: MuseItem[]; busy: boolean; usage: MuseUsage; sessionId: string }>;
    onItem(cb: (item: MuseItem) => void): () => void;
    onBusy(cb: (busy: boolean) => void): () => void;
    onOpen(cb: (target: MuseOpenTarget) => void): () => void;
    onUsage(cb: (usage: MuseUsage) => void): () => void;
  };

  /** Open VSX packages: discovery, install, activation and lifecycle. */
  extensions: {
    search(query: string, opts?: ExtensionSearchOptions): Promise<ExtensionSearchResult>;
    details(namespace: string, name: string, version?: string, targetPlatform?: string): Promise<ExtensionDetails>;
    /** Icon bytes fetched in the main process and returned as a data URL; null when unavailable. */
    icon(url?: string): Promise<string | null>;
    list(): Promise<InstalledExtension[]>;
    install(req: ExtensionInstallRequest): Promise<InstalledExtension>;
    /** Native file picker; resolves null when the user cancels. */
    installVsix(): Promise<InstalledExtension | null>;
    update(id: string): Promise<InstalledExtension>;
    rollback(id: string): Promise<InstalledExtension>;
    setEnabled(id: string, enabled: boolean): Promise<InstalledExtension>;
    uninstall(id: string): Promise<void>;
    themes(): Promise<ExtensionTheme[]>;
    snippets(): Promise<ExtensionSnippetSet[]>;
    /** Active theme ref (packageId/themeId), or null for Polymuse Dark. */
    activeTheme(): Promise<string | null>;
    setActiveTheme(id: string | null): Promise<void>;
    onProgress(cb: (e: ExtensionProgress) => void): () => void;
    onChanged(cb: (list: InstalledExtension[]) => void): () => void;
  };

  /** Full-stack apps under apps/ in the project: run, stop, read logs. */
  apps: {
    /** Folders under apps/ that have a package.json. */
    available(): Promise<string[]>;
    list(): Promise<AppProcState[]>;
    start(app: string, script?: string): Promise<AppProcState>;
    stop(app: string): Promise<void>;
    logs(app: string): Promise<string[]>;
    /** npm install in the app; output goes to its log. Resolves with the exit code. */
    install(app: string): Promise<number>;
    /** Write the full-stack starter to apps/<name>/. Resolves with the folder name. */
    create(name: string, title?: string): Promise<string>;
    onState(cb: (s: AppProcState) => void): () => void;
    onLog(cb: (e: { app: string; lines: string[] }) => void): () => void;
    /** Log lines from workflows run through the workflow API (for the run trace). */
    onWorkflowLog(cb: (e: { at: string; level: "debug" | "info" | "success" | "warn" | "error"; message: string; runId: string; nodeId?: string; language?: string }) => void): () => void;
  };


  /** Built-in blocks that reach outside the graph (database, HTTP, secrets, other workflows) run here. */
  system: {
    invoke(op: string, args: Record<string, unknown>, ctx: { runId: string; nodeId: string }): Promise<unknown>;
  };

  /** Workflows run outside the canvas: by apps, HTTP routes, schedules and Muse. */
  workflows: {
    /** Recent runs, newest first (optionally one workflow's). */
    runs(workflow?: string): Promise<WorkflowRunRecord[]>;
    onRun(cb: (record: WorkflowRunRecord) => void): () => void;
    /** A workflow change that breaks an app, or two workflows claiming one route. */
    onWarnings(cb: (warnings: string[]) => void): () => void;
    /** Tables in the project database. */
    database(): Promise<DatabaseTable[]>;
  };

  /** Deploy to the self-hosted `polymuse-deploy` server. */
  deploy: {
    settings(): Promise<DeploySettings>;
    saveSettings(patch: DeploySettingsPatch): Promise<DeploySettings>;
    /** Checks the saved server URL and token. Never throws. */
    test(): Promise<DeployTestResult>;
    /** Apps and workflows that can be deployed from the open project. */
    targets(): Promise<TargetCandidate[]>;
    /** Packs and uploads, then follows the build. Resolves when it is live, failed, or (wait=false) accepted. */
    start(req: DeployRequest, wait?: boolean): Promise<Deployment>;
    list(): Promise<Deployment[]>;
    get(slug: string): Promise<Deployment>;
    stop(slug: string): Promise<Deployment>;
    restart(slug: string): Promise<Deployment>;
    rollback(slug: string): Promise<Deployment>;
    remove(slug: string, data?: boolean): Promise<void>;
    logs(slug: string): Promise<string>;
    open(slug: string): Promise<void>;
    onEvent(cb: (e: DeployEvent) => void): () => void;
  };

  app: {
    version(): Promise<string>;
    openExternal(url: string): Promise<void>;
    /** Discord Rich Presence settings (the app ID is public, not a secret). */
    discord(): Promise<DiscordSettings>;
    setDiscord(patch: Partial<Pick<DiscordSettings, "enabled" | "showNames">>): Promise<DiscordSettings>;
    /** What the user is looking at, for the Discord status. Fire-and-forget. */
    activity(a: AppActivity): void;
  };
}

declare global {
  interface Window {
    polymuse?: PolymuseDesktopApi;
  }
}

/** IPC channel names (main <-> preload). Not used by the renderer directly. */
export const IPC = {
  hostUrl: "host:url",
  projectCurrent: "project:current",
  projectOpenDialog: "project:openDialog",
  projectOpen: "project:open",
  projectCreateSample: "project:createSample",
  projectRecent: "project:recent",
  projectClose: "project:close",
  projectChanged: "project:changed",
  fsTree: "fs:tree",
  fsRead: "fs:read",
  fsWrite: "fs:write",
  fsCreateFile: "fs:createFile",
  fsCreateDir: "fs:createDir",
  fsRename: "fs:rename",
  fsRemove: "fs:remove",
  fsReveal: "fs:reveal",
  fsChange: "fs:change",
  modulesLanguages: "modules:languages",
  modulesCreate: "modules:create",
  modulesRemove: "modules:remove",
  gwList: "gw:list",
  gwStart: "gw:start",
  gwStop: "gw:stop",
  gwRestart: "gw:restart",
  gwStartAll: "gw:startAll",
  gwLogs: "gw:logs",
  gwGg: "gw:gg",
  gwInstallGg: "gw:installGg",
  gwInstallProgress: "gw:installProgress",
  gwSetGgPath: "gw:setGgPath",
  gwState: "gw:state",
  gwLog: "gw:log",
  ptyCreate: "pty:create",
  ptyWrite: "pty:write",
  ptyResize: "pty:resize",
  ptyKill: "pty:kill",
  ptyData: "pty:data",
  ptyExit: "pty:exit",
  museSettings: "muse:settings",
  museSaveSettings: "muse:saveSettings",
  museTest: "muse:test",
  museModels: "muse:models",
  museSend: "muse:send",
  museStop: "muse:stop",
  museApprove: "muse:approve",
  museUndo: "muse:undo",
  museReset: "muse:reset",
  museHistory: "muse:history",
  museItem: "muse:item",
  museBusy: "muse:busy",
  museOpen: "muse:open",
  museDiff: "muse:diff",
  museUsage: "muse:usage",
  museSessions: "muse:sessions",
  museOpenSession: "muse:openSession",
  museDeleteSession: "muse:deleteSession",
  appVersion: "app:version",
  appOpenExternal: "app:openExternal",
  appDiscord: "app:discord",
  appSetDiscord: "app:setDiscord",
  appActivity: "app:activity",
  appsAvailable: "apps:available",
  appsList: "apps:list",
  appsStart: "apps:start",
  appsStop: "apps:stop",
  appsLogs: "apps:logs",
  appsInstall: "apps:install",
  appsCreate: "apps:create",
  appsState: "apps:state",
  appsLog: "apps:log",
  deploySettings: "deploy:settings",
  deploySaveSettings: "deploy:saveSettings",
  deployTest: "deploy:test",
  deployTargets: "deploy:targets",
  deployStart: "deploy:start",
  deployList: "deploy:list",
  deployGet: "deploy:get",
  deployStop: "deploy:stop",
  deployRestart: "deploy:restart",
  deployRollback: "deploy:rollback",
  deployRemove: "deploy:remove",
  deployLogs: "deploy:logs",
  deployOpen: "deploy:open",
  deployEvent: "deploy:event",
  workflowApiLog: "workflowApi:log",
  systemInvoke: "system:invoke",
  workflowsRuns: "workflows:runs",
  workflowsRun: "workflows:run",
  workflowsWarnings: "workflows:warnings",
  workflowsDatabase: "workflows:database",
  extSearch: "ext:search",
  extDetails: "ext:details",
  extIcon: "ext:icon",
  extList: "ext:list",
  extInstall: "ext:install",
  extInstallVsix: "ext:installVsix",
  extUpdate: "ext:update",
  extRollback: "ext:rollback",
  extSetEnabled: "ext:setEnabled",
  extUninstall: "ext:uninstall",
  extThemes: "ext:themes",
  extSnippets: "ext:snippets",
  extActiveTheme: "ext:activeTheme",
  extSetActiveTheme: "ext:setActiveTheme",
  extProgress: "ext:progress",
  extChanged: "ext:changed"
} as const;
