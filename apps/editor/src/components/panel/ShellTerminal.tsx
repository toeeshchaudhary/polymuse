import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { desktop } from "../../lib/desktop";

/**
 * One shell per app session. The xterm instance and its DOM element live outside React so
 * the shell survives the panel closing or switching tabs; the component only re-parents it.
 */
interface Session {
  term: Terminal;
  fit: FitAddon;
  el: HTMLDivElement;
  id: number | null;
  exited: boolean;
}
let session: Session | null = null;

function getSession(): Session {
  if (session) return session;
  const term = new Terminal({
    fontFamily: '"JetBrains Mono Variable", "Cascadia Code", Consolas, monospace',
    fontSize: 13,
    lineHeight: 1.25,
    cursorBlink: true,
    allowProposedApi: false,
    scrollback: 5000,
    theme: {
      background: "#181818",
      foreground: "#cccccc",
      cursor: "#cccccc",
      selectionBackground: "#264f78",
      black: "#000000",
      red: "#f14c4c",
      green: "#23d18b",
      yellow: "#f5f543",
      blue: "#3b8eea",
      magenta: "#d670d6",
      cyan: "#29b8db",
      white: "#e5e5e5",
      brightBlack: "#666666",
      brightRed: "#f14c4c",
      brightGreen: "#23d18b",
      brightYellow: "#f5f543",
      brightBlue: "#3b8eea",
      brightMagenta: "#d670d6",
      brightCyan: "#29b8db",
      brightWhite: "#e5e5e5"
    }
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const el = document.createElement("div");
  el.style.position = "absolute";
  el.style.inset = "4px 0 0 12px";
  session = { term, fit, el, id: null, exited: false };
  return session;
}

async function spawn(s: Session) {
  if (!desktop) return;
  s.exited = false;
  const { cols, rows } = s.term;
  s.id = await desktop.terminal.create({ cols, rows });
}

let wired = false;
function wire(s: Session) {
  if (wired || !desktop) return;
  wired = true;
  s.term.onData((d) => {
    if (s.exited) {
      // Any key after exit starts a fresh shell, like VS Code's "press any key".
      s.term.reset();
      void spawn(s);
      return;
    }
    if (s.id !== null) desktop!.terminal.write(s.id, d);
  });
  s.term.onResize(({ cols, rows }) => {
    if (s.id !== null && !s.exited) desktop!.terminal.resize(s.id, cols, rows);
  });
  desktop.terminal.onData((id, data) => {
    if (id === s.id) s.term.write(data);
  });
  desktop.terminal.onExit((id, code) => {
    if (id !== s.id) return;
    s.exited = true;
    s.term.write(`\r\n\x1b[90mShell exited with code ${code}. Press any key to start a new one.\x1b[0m\r\n`);
  });
}

export function ShellTerminal({ visible }: { visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const s = getSession();
    const h = host.current;
    if (!h) return;
    h.appendChild(s.el);
    if (!s.term.element) s.term.open(s.el);
    wire(s);
    const ro = new ResizeObserver(() => {
      if (h.offsetWidth > 0 && h.offsetHeight > 0) {
        try {
          s.fit.fit();
        } catch {
          /* not laid out yet */
        }
      }
    });
    ro.observe(h);
    if (s.id === null) {
      s.fit.fit();
      spawn(s).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    }
    return () => {
      ro.disconnect();
      if (s.el.parentElement === h) h.removeChild(s.el);
    };
  }, []);

  useEffect(() => {
    if (visible) {
      const s = getSession();
      requestAnimationFrame(() => {
        try {
          s.fit.fit();
        } catch {
          /* ignore */
        }
        s.term.focus();
      });
    }
  }, [visible]);

  return (
    <div className="relative h-full bg-panel">
      <div ref={host} className="absolute inset-0" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-[13px] text-error">
          Couldn't start a shell: {error}
        </div>
      )}
    </div>
  );
}
