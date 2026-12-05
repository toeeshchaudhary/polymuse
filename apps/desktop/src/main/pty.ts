import type { IPty } from "node-pty";
import { createRequire } from "node:module";
import os from "node:os";

// node-pty is a native module; load it lazily so a missing build only disables the
// terminal instead of the whole app.
const require = createRequire(__filename);

export class Terminals {
  private next = 1;
  private ptys = new Map<number, IPty>();

  constructor(
    private onData: (id: number, data: string) => void,
    private onExit: (id: number, code: number) => void
  ) {}

  create(opts: { cols: number; rows: number; cwd: string }): number {
    const pty = require("node-pty") as typeof import("node-pty");
    const shell =
      process.platform === "win32"
        ? process.env.POLYMUSE_SHELL ?? "powershell.exe"
        : process.env.POLYMUSE_SHELL ?? process.env.SHELL ?? "/bin/bash";
    const p = pty.spawn(shell, [], {
      name: "xterm-256color",
      cols: Math.max(2, opts.cols),
      rows: Math.max(2, opts.rows),
      cwd: opts.cwd || os.homedir(),
      env: { ...process.env, TERM_PROGRAM: "polymuse" } as Record<string, string>,
      // Bundled ConPTY (as VS Code ships): newer rendering, and its kill path skips the
      // console-list helper that crashes with "AttachConsole failed" on shutdown.
      ...(process.platform === "win32" ? { useConptyDll: true } : {})
    });
    const id = this.next++;
    this.ptys.set(id, p);
    p.onData((d) => this.onData(id, d));
    p.onExit(({ exitCode }) => {
      this.ptys.delete(id);
      this.onExit(id, exitCode);
    });
    return id;
  }

  write(id: number, data: string) {
    this.ptys.get(id)?.write(data);
  }

  resize(id: number, cols: number, rows: number) {
    try {
      this.ptys.get(id)?.resize(Math.max(2, cols), Math.max(2, rows));
    } catch {
      /* resize after exit */
    }
  }

  kill(id: number) {
    this.ptys.get(id)?.kill();
    this.ptys.delete(id);
  }

  killAll() {
    for (const id of [...this.ptys.keys()]) this.kill(id);
  }
}
