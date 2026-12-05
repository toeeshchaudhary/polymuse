/**
 * The Muse agent loop. Runs in the main process: the model client, the API key and every
 * tool stay here; the renderer only sees transcript items over IPC.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { MuseContext, MuseDiffFile, MuseItem, MuseOpenTarget, MuseSessionSummary, MuseTestResult, MuseUsage } from "@polymuse/ide-protocol";
import { complete, stream, type ChatMessage, type ModelConfig } from "./model";
import { SYSTEM_PROMPT } from "./prompt";
import { autonomy, modelConfig } from "./store";
import { Snapshot, restore, runTool, toolSpecs, type ToolContext } from "./tools";

/** Rough character budget for the conversation before old tool output is trimmed. */
const CONTEXT_CHARS = 350_000;

export interface MuseHost {
  project: ToolContext["project"];
  gateways: ToolContext["gateways"];
  openProject: ToolContext["openProject"];
  projectsDir: ToolContext["projectsDir"];
  apps: ToolContext["apps"];
  checkPage: ToolContext["checkPage"];
  workflowContracts: ToolContext["workflowContracts"];
  runtime: ToolContext["runtime"];
  deployReady: ToolContext["deployReady"];
  deploy: ToolContext["deploy"];
  emitItem(item: MuseItem): void;
  emitBusy(busy: boolean): void;
  emitOpen(target: MuseOpenTarget): void;
  emitUsage(usage: MuseUsage): void;
  /** Where conversations are saved (outside the project, so they are never committed). */
  sessionsDir(): string;
}

interface SavedSession {
  id: string;
  title: string;
  project: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  items: MuseItem[];
  usage: MuseUsage;
}

const SESSION_ID = /^[0-9a-f-]{36}$/;
const estimate = (chars: number) => Math.ceil(chars / 4);

export class MuseService {
  private messages: ChatMessage[] = [];
  private items: MuseItem[] = [];
  private busy = false;
  private abort?: AbortController;
  private approvals = new Map<string, (allow: boolean) => void>();
  private snapshots = new Map<string, Snapshot>();
  private lastChangeTurn?: string;
  private usage: MuseUsage = { promptTokens: 0, completionTokens: 0, estimated: false };
  private sessionId: string = randomUUID();
  private createdAt = new Date().toISOString();
  private sessionProject: string | null = null;

  constructor(private host: MuseHost) {}

  history() {
    return { items: this.items, busy: this.busy, usage: this.usage, sessionId: this.sessionId };
  }

  // ---- Sessions: one JSON file per conversation in userData/muse-sessions ----

  private sessionFile(id: string) {
    if (!SESSION_ID.test(id)) throw new Error("Unknown conversation.");
    return path.join(this.host.sessionsDir(), `${id}.json`);
  }

  /** Write the current conversation (no-op until the user has said something). */
  private persist() {
    const first = this.items.find((i) => i.kind === "user");
    if (!first || first.kind !== "user") return;
    this.sessionProject ??= this.host.project()?.root ?? null;
    const data: SavedSession = {
      id: this.sessionId,
      title: first.text.replace(/\s+/g, " ").trim().slice(0, 80),
      project: this.sessionProject,
      createdAt: this.createdAt,
      updatedAt: new Date().toISOString(),
      // Pending approvals and streaming text don't survive a restart; store them settled.
      items: this.items.map((i): MuseItem =>
        i.kind === "approval" && i.status === "pending" ? { ...i, status: "denied" } : i.kind === "assistant" && i.streaming ? { ...i, streaming: false } : i
      ),
      messages: this.messages,
      usage: this.usage
    };
    try {
      const dir = this.host.sessionsDir();
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      const f = this.sessionFile(this.sessionId);
      writeFileSync(`${f}.tmp`, JSON.stringify(data));
      renameSync(`${f}.tmp`, f);
    } catch (e) {
      console.warn("[muse] could not save the conversation:", e);
    }
  }

  sessions(): MuseSessionSummary[] {
    const dir = this.host.sessionsDir();
    if (!existsSync(dir)) return [];
    const out: MuseSessionSummary[] = [];
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".json")) continue;
      try {
        const s = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as SavedSession;
        out.push({ id: s.id, title: s.title, project: s.project, updatedAt: s.updatedAt, messages: s.items.filter((i) => i.kind === "user").length });
      } catch {
        // A damaged file shouldn't hide the others.
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async openSession(id: string) {
    if (this.busy) throw new Error("Wait for Muse to finish (or press Stop) before switching conversations.");
    const s = JSON.parse(readFileSync(this.sessionFile(id), "utf8")) as SavedSession;
    this.persist();
    this.clear();
    this.sessionId = s.id;
    this.createdAt = s.createdAt;
    this.sessionProject = s.project;
    this.messages = s.messages;
    this.items = s.items;
    this.usage = s.usage;
    this.host.emitUsage(this.usage);
    // The system prompt may have changed since; keep the conversation, refresh the instructions.
    if (this.messages[0]?.role === "system") this.messages[0] = { role: "system", content: SYSTEM_PROMPT };
    const here = this.host.project()?.root ?? null;
    if (s.project && s.project !== here) {
      this.messages.push({
        role: "user",
        content: `[Conversation reopened. It was in project ${s.project}; the project open now is ${here ?? "none"}. Check project_info before touching files.]`
      });
    }
  }

  deleteSession(id: string) {
    if (this.busy && id === this.sessionId) throw new Error("Muse is working in this conversation. Press Stop first.");
    const f = this.sessionFile(id);
    if (existsSync(f)) unlinkSync(f);
    if (id === this.sessionId) this.clear();
  }

  private clear() {
    this.messages = [];
    this.items = [];
    this.snapshots.clear();
    this.lastChangeTurn = undefined;
    this.usage = { promptTokens: 0, completionTokens: 0, estimated: false };
    this.sessionId = randomUUID();
    this.createdAt = new Date().toISOString();
    this.sessionProject = null;
    this.host.emitUsage(this.usage);
  }

  private upsert(item: MuseItem) {
    const i = this.items.findIndex((x) => x.id === item.id);
    if (i >= 0) this.items[i] = item;
    else this.items.push(item);
    this.host.emitItem(item);
  }

  private setBusy(b: boolean) {
    this.busy = b;
    this.host.emitBusy(b);
  }

  private async config(): Promise<ModelConfig> {
    const c = await modelConfig();
    if (!c.baseUrl || !c.model) throw new Error("Muse isn't set up yet. Open Muse settings and enter a base URL and model.");
    return c;
  }

  async test(): Promise<MuseTestResult> {
    let cfg: ModelConfig;
    try {
      cfg = await this.config();
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
    try {
      const r = await complete(
        cfg,
        [
          { role: "system", content: "You are a connectivity test. Always call the ping tool." },
          { role: "user", content: "Call the ping tool with word set to hello." }
        ],
        [{ type: "function", function: { name: "ping", description: "Connectivity check", parameters: { type: "object", properties: { word: { type: "string" } }, required: ["word"] } } }],
        AbortSignal.timeout(60_000)
      );
      if (r.toolCalls.length) return { ok: true, detail: `${cfg.model} answered and called a tool. Muse is ready.` };
      return {
        ok: false,
        detail: `${cfg.model} answered but didn't call the tool, so it probably can't use tools. Muse needs a model with tool (function) calling. Reply: ${r.text.slice(0, 160) || "(empty)"}`
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { ok: false, detail: /fetch failed|ECONNREFUSED|ENOTFOUND/i.test(msg) ? `Couldn't reach ${cfg.baseUrl}. Check the URL and your connection.` : msg };
    }
  }

  stop() {
    this.abort?.abort();
    for (const [, resolve] of this.approvals) resolve(false);
    this.approvals.clear();
  }

  approve(id: string, allow: boolean) {
    this.approvals.get(id)?.(allow);
  }

  async reset() {
    this.stop();
    this.persist();
    this.clear();
  }

  /** Before/after for every file a turn changed. "after" is read from disk now. */
  diff(turn: string): MuseDiffFile[] {
    const snap = this.snapshots.get(turn);
    if (!snap) throw new Error("This turn's changes are no longer available (only the latest turn can be reviewed).");
    const project = this.host.project();
    return [...snap.originals.entries()].map(([abs, before]) => ({
      path: project ? project.rel(abs) : abs,
      before,
      after: existsSync(abs) ? readFileSync(abs, "utf8") : null
    }));
  }

  async undoTurn(turn: string) {
    if (this.busy) throw new Error("Wait for Muse to finish (or press Stop) before undoing.");
    if (turn !== this.lastChangeTurn) throw new Error("Only the most recent turn's changes can be undone.");
    const snap = this.snapshots.get(turn);
    if (!snap) throw new Error("Nothing to undo for this turn.");
    restore(snap, (abs, content) => writeFileSync(abs, content, "utf8"));
    this.snapshots.delete(turn);
    this.lastChangeTurn = undefined;
    const item = this.items.find((i) => i.kind === "changes" && i.turn === turn);
    if (item && item.kind === "changes") this.upsert({ ...item, undone: true });
    this.messages.push({ role: "user", content: "[The user undid every file change from your previous turn. Those edits no longer exist.]" });
    this.persist();
  }

  /** Trim old tool output once the conversation gets long; recent messages stay intact. */
  private compact() {
    let total = this.messages.reduce((n, m) => n + (("content" in m && m.content) || "").length, 0);
    for (let i = 1; i < this.messages.length - 12 && total > CONTEXT_CHARS; i++) {
      const m = this.messages[i];
      if (m.role === "tool" && m.content.length > 300) {
        total -= m.content.length - 60;
        this.messages[i] = { ...m, content: "[older tool output trimmed]" };
      }
    }
  }

  async send(text: string, context?: MuseContext) {
    if (this.busy) throw new Error("Muse is still working. Press Stop first.");
    const cfg = await this.config();
    const { maxSteps, turnTokenBudget } = await modelConfig();
    if (!this.messages.length) this.messages.push({ role: "system", content: SYSTEM_PROMPT });
    // What's on screen, so "change this block" or "make it faster" points at something.
    this.messages.push({ role: "user", content: text + canvasNote(context) });
    this.upsert({ id: randomUUID(), kind: "user", text });

    const turn = randomUUID();
    const snapshot = new Snapshot();
    const abort = new AbortController();
    this.abort = abort;
    this.setBusy(true);

    const ctx: ToolContext = {
      project: this.host.project,
      gateways: this.host.gateways,
      openProject: this.host.openProject,
      projectsDir: this.host.projectsDir,
      apps: this.host.apps,
      checkPage: this.host.checkPage,
      workflowContracts: this.host.workflowContracts,
      runtime: this.host.runtime,
      deployReady: this.host.deployReady,
      deploy: this.host.deploy,
      open: (target) => this.host.emitOpen(target),
      autonomy,
      snapshot,
      signal: abort.signal,
      approve: (message) =>
        new Promise<boolean>((resolve) => {
          if (abort.signal.aborted) return resolve(false);
          const id = randomUUID();
          // Register before announcing it, so an answer that comes straight back isn't lost.
          this.approvals.set(id, (allow) => {
            this.approvals.delete(id);
            this.upsert({ id, kind: "approval", message, status: allow ? "allowed" : "denied" });
            resolve(allow);
          });
          this.upsert({ id, kind: "approval", message, status: "pending" });
        })
    };

    let turnTokens = 0;
    try {
      for (let step = 0; step < maxSteps; step++) {
        if (turnTokens > turnTokenBudget) {
          this.upsert({
            id: randomUUID(),
            kind: "error",
            text: `This message used about ${Math.round(turnTokens / 1000)}k tokens (limit ${Math.round(turnTokenBudget / 1000)}k), so Muse paused to save your credits. Say "continue" to keep going, or raise the limit in Muse settings.`
          });
          return;
        }
        if (abort.signal.aborted) throw new Error("Stopped");
        this.compact();
        const textId = randomUUID();
        let shown = "";
        const result = await stream(
          cfg,
          this.messages,
          toolSpecs,
          (delta) => {
            shown += delta;
            this.upsert({ id: textId, kind: "assistant", text: shown, streaming: true });
          },
          abort.signal
        );
        if (shown) this.upsert({ id: textId, kind: "assistant", text: shown, streaming: false });
        const sent = this.messages.reduce((n, m) => n + JSON.stringify(m).length, 0);
        const prompt = result.usage?.prompt_tokens ?? estimate(sent);
        const completion = result.usage?.completion_tokens ?? estimate(result.text.length + result.toolCalls.reduce((n, c) => n + c.function.arguments.length, 0));
        turnTokens += prompt + completion;
        this.usage = {
          promptTokens: this.usage.promptTokens + prompt,
          completionTokens: this.usage.completionTokens + completion,
          estimated: this.usage.estimated || !result.usage
        };
        this.host.emitUsage(this.usage);
        this.messages.push({ role: "assistant", content: result.text || null, ...(result.toolCalls.length ? { tool_calls: result.toolCalls } : {}) });

        if (!result.toolCalls.length) {
          if (result.finishReason === "length") this.upsert({ id: randomUUID(), kind: "error", text: "The model hit its output limit mid-answer. Ask it to continue." });
          return;
        }
        if (result.finishReason === "length") {
          // Tool arguments may be cut off; let the model resend them rather than running half a call.
          for (const call of result.toolCalls) {
            this.messages.push({ role: "tool", tool_call_id: call.id, content: "Your output was cut off by the length limit, so this call was not run. Send it again, shorter (e.g. split a big file into write_file + edit_file)." });
          }
          continue;
        }
        for (const call of result.toolCalls) {
          if (abort.signal.aborted) {
            this.messages.push({ role: "tool", tool_call_id: call.id, content: "Not run: the user pressed Stop." });
            continue;
          }
          const id = randomUUID();
          this.upsert({ id, kind: "tool", name: call.function.name, title: `${call.function.name}…`, status: "running" });
          const out = await runTool(call.function.name, call.function.arguments, ctx);
          this.upsert({ id, kind: "tool", name: call.function.name, title: out.title, status: out.ok ? "ok" : "error", detail: out.detail ?? (out.ok ? undefined : out.content), call: out.call });
          this.messages.push({ role: "tool", tool_call_id: call.id, content: out.content });
        }
      }
      this.upsert({ id: randomUUID(), kind: "error", text: `Muse paused after ${maxSteps} steps on this message. Say "continue" to keep going, or raise "Steps per message" in Muse settings.` });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const stopped = abort.signal.aborted || msg === "Stopped";
      this.upsert({ id: randomUUID(), kind: "error", text: stopped ? "Stopped." : msg });
      // Keep the transcript valid for the next turn: every tool call needs a result.
      const last = this.messages[this.messages.length - 1];
      if (last?.role === "assistant" && last.tool_calls?.length) {
        for (const c of last.tool_calls) this.messages.push({ role: "tool", tool_call_id: c.id, content: "Not run." });
      }
    } finally {
      this.abort = undefined;
      if (snapshot.originals.size) {
        const project = this.host.project();
        const files = [...snapshot.originals.keys()].map((abs) => (project ? project.rel(abs) : abs)).filter((f) => !f.startsWith(".."));
        this.snapshots.set(turn, snapshot);
        this.lastChangeTurn = turn;
        this.upsert({ id: `changes-${turn}`, kind: "changes", turn, files, undone: false });
      }
      this.persist();
      this.setBusy(false);
    }
  }
}

/** "[On the canvas: workflows/x.polymuse.json; selected: Total (sum), …]" appended to the user's message. */
export function canvasNote(context?: MuseContext): string {
  if (!context?.workflow) return "";
  const name = context.workflow.replace(/^workflows\//, "").replace(/\.polymuse\.json$/, "");
  const sel = (context.selected ?? []).slice(0, 12).map((n) => `${n.label ? `${n.label} ` : ""}(id ${n.id}, ${n.functionId.replace(/^polymuse\.native::/, "block ").replace(/^mod:([^:]+)::/, "$1.")})`);
  return `\n\n[On the canvas: workflow ${name}${sel.length ? `; selected: ${sel.join(", ")}` : "; nothing selected"}. "This", "it" or "the block" likely means ${sel.length ? "the selection" : "this workflow"}.]`;
}
