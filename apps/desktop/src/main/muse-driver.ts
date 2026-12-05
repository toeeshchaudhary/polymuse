/**
 * Development aid: drive Muse end to end from a script, in the real app (real key store,
 * modules, app processes, page checks). Off unless POLYMUSE_DRIVE names a JSON file:
 *
 *   { "sessions": [{ "project": "/abs/dir", "prompts": ["…"], "log": "/abs/transcript.md" }], "quit": true }
 *
 * Each session opens its project and starts a fresh conversation; each prompt runs as one Muse
 * turn; approvals are granted; the transcript is appended to the session's log as it happens;
 * the app quits afterwards when `quit` is set.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import type { MuseItem, MuseOpenTarget } from "@polymuse/ide-protocol";
import type { MuseService } from "./muse/service";

interface DriveSession {
  project?: string | null;
  prompts: string[];
  log: string;
  /** After the prompts: open workflows in the editor (as an app view, which runs it) and screenshot the window. */
  show?: { workflow: string; app?: boolean; waitMs?: number; shot: string; scroll?: number[] }[];
}

export interface DriverHooks {
  openProject(root: string): Promise<unknown>;
  open(target: MuseOpenTarget): void;
  capture(file: string): Promise<void>;
  /** Scroll the editor's main scrollable pane to y (px). */
  scroll(y: number): Promise<void>;
  quit(): void;
}

interface DriveScript {
  sessions: DriveSession[];
  quit?: boolean;
}

export class MuseDriver {
  private seen = new Map<string, string>();
  private log = "";
  constructor(
    private script: DriveScript,
    private muse: MuseService
  ) {}

  static fromEnv(muse: MuseService): MuseDriver | null {
    const file = process.env.POLYMUSE_DRIVE;
    if (!file) return null;
    return new MuseDriver(JSON.parse(readFileSync(file, "utf8")) as DriveScript, muse);
  }

  private write(text: string) {
    if (this.log) appendFileSync(this.log, text + "\n");
  }

  /** Called for every transcript item the service emits. */
  onItem(item: MuseItem) {
    if (item.kind === "approval" && item.status === "pending") {
      this.write(`> approval granted: ${item.message}`);
      setTimeout(() => this.muse.approve(item.id, true), 50);
      return;
    }
    if (item.kind === "assistant" && item.streaming) return;
    if (item.kind === "tool" && item.status === "running") return;
    const line =
      item.kind === "tool"
        ? `- tool ${item.name} [${item.status}] ${item.title}${item.status === "error" && item.detail ? `\n    ${item.detail.slice(0, 1200).replace(/\n/g, "\n    ")}` : ""}`
        : item.kind === "assistant"
          ? `\n**Muse:** ${item.text}\n`
          : item.kind === "user"
            ? `\n## User\n${item.text}\n`
            : `- ${item.kind}: ${JSON.stringify(item).slice(0, 400)}`;
    if (this.seen.get(item.id) === line) return;
    this.seen.set(item.id, line);
    this.write(line);
  }

  async run(hooks: DriverHooks) {
    for (const session of this.script.sessions) {
      this.log = session.log;
      if (!existsSync(this.log)) writeFileSync(this.log, `# Muse drive ${new Date().toISOString()}\n`);
      try {
        await this.muse.reset();
        if (session.project) await hooks.openProject(session.project);
        for (const [i, prompt] of session.prompts.entries()) {
          const started = Date.now();
          this.write(`\n---\n### Prompt ${i + 1}/${session.prompts.length}`);
          await this.muse.send(prompt);
          const u = this.muse.history().usage;
          this.write(`\n_turn took ${Math.round((Date.now() - started) / 1000)}s; session tokens ${u ? u.promptTokens + u.completionTokens : "?"}_`);
        }
        // A project that was just opened needs a moment to load in the editor and start its modules.
        if (session.show?.length && !session.prompts.length) await new Promise((r) => setTimeout(r, 10_000));
        for (const v of session.show ?? []) {
          hooks.open({ kind: "workflow", path: `workflows/${v.workflow}.polymuse.json`, ...(v.app ? { app: true } : {}) } as MuseOpenTarget);
          await new Promise((r) => setTimeout(r, v.waitMs ?? 8000));
          await hooks.capture(v.shot);
          this.write(`- screenshot of ${v.workflow}: ${v.shot}`);
          for (const [k, y] of (v.scroll ?? []).entries()) {
            await hooks.scroll(y);
            await new Promise((r) => setTimeout(r, 1500));
            const file = v.shot.replace(/\.png$/, `-${k + 1}.png`);
            await hooks.capture(file);
            this.write(`- screenshot of ${v.workflow} at ${y}px: ${file}`);
          }
        }
        this.write("\nDRIVE DONE");
      } catch (e) {
        this.write(`\nDRIVE FAILED: ${e instanceof Error ? e.stack : e}`);
      }
    }
    if (this.script.quit) hooks.quit();
  }
}
