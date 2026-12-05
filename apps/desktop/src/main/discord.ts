/**
 * Discord Rich Presence over Discord's local IPC socket (no dependency, no network).
 * Frames are: int32 LE opcode, int32 LE byte length, UTF-8 JSON. Opcode 0 = handshake,
 * 1 = command. If Discord isn't running, we retry quietly every 30 s.
 *
 * Privacy: by default the status says what you're doing ("Editing a workflow",
 * "Python + TypeScript") but never names a project, file or workflow. Names appear
 * only when the user turns on "show project name".
 */
import net from "node:net";
import path from "node:path";

export interface DiscordActivity {
  /** What the user is doing in the renderer. */
  view: "welcome" | "workflow" | "code" | "app";
  workflow: string | null;
  file: string | null;
  running: boolean;
}

export interface DiscordContext {
  clientId: () => string | null;
  enabled: () => boolean;
  showNames: () => boolean;
  project: () => { name: string; languages: string[] } | null;
  museBusy: () => boolean;
}

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const RETRY_MS = 30_000;

const LANG: Record<string, string> = {
  python: "Python",
  typescript: "TypeScript",
  javascript: "JavaScript",
  java: "Java",
  csharp: "C#",
  php: "PHP",
  ruby: "Ruby"
};

function pipePath(i: number) {
  // Tests point this at a fake Discord.
  if (process.env.POLYMUSE_DISCORD_PIPE) return `${process.env.POLYMUSE_DISCORD_PIPE}-${i}`;
  if (process.platform === "win32") return `\\\\?\\pipe\\discord-ipc-${i}`;
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || "/tmp";
  return path.join(base.replace(/\/$/, ""), `discord-ipc-${i}`);
}

function encode(op: number, payload: unknown) {
  const json = Buffer.from(JSON.stringify(payload), "utf8");
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

export class DiscordPresence {
  private socket: net.Socket | null = null;
  private ready = false;
  private connecting = false;
  private retry: NodeJS.Timeout | null = null;
  private pending: NodeJS.Timeout | null = null;
  private activity: DiscordActivity = { view: "welcome", workflow: null, file: null, running: false };
  private since = Date.now();
  private lastSent = "";
  private connectedId: string | null = null;

  constructor(private ctx: DiscordContext) {}

  /** Renderer-reported activity; coalesced so rapid changes send one update. */
  setActivity(a: Partial<DiscordActivity>) {
    this.activity = { ...this.activity, ...a };
    this.schedule();
  }

  /** Something in the main process changed (project, Muse busy, settings). */
  refresh() {
    if (!this.ctx.enabled() || !this.ctx.clientId()) return this.disconnect(true);
    if (this.connectedId && this.connectedId !== this.ctx.clientId()) this.disconnect(false);
    if (!this.ready) return void this.connect();
    this.schedule();
  }

  projectOpened() {
    this.since = Date.now();
    this.refresh();
  }

  private schedule() {
    if (this.pending) return;
    this.pending = setTimeout(() => {
      this.pending = null;
      this.send();
    }, 400);
  }

  private connect(i = 0) {
    const id = this.ctx.clientId();
    if (this.connecting || this.ready || !id || !this.ctx.enabled()) return;
    this.connecting = true;
    const sock = net.createConnection(pipePath(i));
    let buf = Buffer.alloc(0);
    sock.once("connect", () => {
      this.socket = sock;
      this.connectedId = id;
      sock.write(encode(OP_HANDSHAKE, { v: 1, client_id: id }));
    });
    sock.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 8) {
        const op = buf.readInt32LE(0);
        const len = buf.readInt32LE(4);
        if (buf.length < 8 + len) break;
        let msg: { evt?: string; cmd?: string; data?: { message?: string } } = {};
        try {
          msg = JSON.parse(buf.subarray(8, 8 + len).toString("utf8"));
        } catch {
          // ignore a malformed frame
        }
        buf = buf.subarray(8 + len);
        if (op === OP_CLOSE) return sock.destroy();
        if (msg.evt === "READY") {
          this.ready = true;
          this.connecting = false;
          this.lastSent = "";
          this.send();
        } else if (msg.evt === "ERROR") console.warn("[discord]", msg.data?.message);
      }
    });
    sock.once("error", () => {
      sock.destroy();
      this.connecting = false;
      // Discord listens on the first free of discord-ipc-0…9.
      if (!this.ready && i < 9) this.connect(i + 1);
      else this.later();
    });
    sock.once("close", () => {
      const wasReady = this.ready;
      this.ready = false;
      this.connecting = false;
      this.socket = null;
      if (wasReady) this.later();
    });
  }

  private later() {
    if (this.retry || !this.ctx.enabled()) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      this.connect();
    }, RETRY_MS);
  }

  /** Clear the status and close the socket. `stop` also cancels reconnects. */
  disconnect(stop: boolean) {
    if (this.retry && stop) {
      clearTimeout(this.retry);
      this.retry = null;
    }
    if (this.socket && this.ready) this.socket.write(encode(OP_FRAME, { cmd: "SET_ACTIVITY", args: { pid: process.pid }, nonce: String(Date.now()) }));
    this.socket?.end();
    this.socket = null;
    this.ready = false;
    this.connectedId = null;
    this.lastSent = "";
  }

  /** What the status says, exported for tests. */
  describe(): { details: string; state?: string } {
    const a = this.activity;
    const p = this.ctx.project();
    const names = this.ctx.showNames();
    if (!p) return { details: "On the Welcome screen" };
    const langs = [...new Set(p.languages.map((l) => LANG[l] ?? l))];
    const where = names ? p.name : langs.length ? langs.join(" + ") : "An empty project";
    let details: string;
    if (this.ctx.museBusy()) details = "Building with Muse";
    else if (a.running) details = names && a.workflow ? `Running ${a.workflow}` : "Running a workflow";
    else if (a.view === "app") details = names && a.workflow ? `Using the ${a.workflow} app` : "Using a workflow app";
    else if (a.view === "code") details = names && a.file ? `Editing ${a.file}` : "Writing code";
    else if (a.view === "workflow") details = names && a.workflow ? `Editing ${a.workflow}` : "Editing a workflow";
    else details = "Exploring a project";
    return { details, state: names && langs.length ? `${where} · ${langs.join(" + ")}` : where };
  }

  private send() {
    if (!this.socket || !this.ready) return;
    const { details, state } = this.describe();
    const activity = {
      details: details.slice(0, 128),
      ...(state ? { state: state.slice(0, 128) } : {}),
      timestamps: { start: this.since },
      assets: { large_image: "polymuse", large_text: "Polymuse: different languages, one canvas" },
      instance: false
    };
    const key = JSON.stringify(activity);
    if (key === this.lastSent) return;
    this.lastSent = key;
    this.socket.write(encode(OP_FRAME, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity }, nonce: String(Date.now()) }));
  }
}
