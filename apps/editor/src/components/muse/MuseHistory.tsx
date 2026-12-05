import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { MuseSessionSummary } from "@polymuse/ide-protocol";
import { desktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { useMuse } from "../../stores/muse";
import { useRuntime } from "../../stores/runtime";

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Saved conversations. `limit` shows only the most recent few (the empty-chat state);
 * without it this is the full History list.
 */
export function MuseHistory({ limit, onOpened }: { limit?: number; onOpened?: () => void }) {
  const [sessions, setSessions] = useState<MuseSessionSummary[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const busy = useMuse((s) => s.busy);
  const reload = useMuse((s) => s.reload);
  const notify = useRuntime((s) => s.notify);

  const refresh = async () => {
    if (!desktop) return;
    const [list, h] = await Promise.all([desktop.muse.sessions(), desktop.muse.history()]);
    setSessions(list);
    setCurrent(h.sessionId);
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (id: string) => {
    try {
      await desktop?.muse.openSession(id);
      await reload();
      onOpened?.();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), "error");
    }
  };
  const remove = async (s: MuseSessionSummary) => {
    try {
      await desktop?.muse.deleteSession(s.id);
      if (s.id === current) await reload();
      await refresh();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), "error");
    }
  };

  if (!sessions) return null;
  const shown = limit ? sessions.filter((s) => s.id !== current).slice(0, limit) : sessions;
  if (limit && !shown.length) return null;

  return (
    <section aria-label={limit ? "Recent conversations" : "Conversation history"}>
      {limit ? <p className="mb-2 mt-5 text-[12px] font-semibold text-bright">Pick up where you left off</p> : null}
      {!shown.length ? (
        <p className="pt-2 text-[13px] text-muted">No saved conversations yet. Every conversation is kept here once you send a message.</p>
      ) : (
        <ul className="-mx-2 space-y-0.5">
          {shown.map((s) => (
            <li key={s.id} className={cx("group flex items-start gap-1 rounded-sm hover:bg-hover", s.id === current && "bg-hover")}>
              <button
                className="min-w-0 flex-1 px-2 py-1.5 text-left disabled:opacity-50"
                disabled={busy}
                onClick={() => void open(s.id)}
                title={busy ? "Muse is working. Stop it first to switch conversations." : s.title}
              >
                <span className="block truncate text-[12.5px] text-text">{s.title}</span>
                <span className="block truncate text-[11.5px] text-muted">
                  {s.project ? `${base(s.project)} · ` : ""}
                  {ago(s.updatedAt)} · {s.messages} message{s.messages === 1 ? "" : "s"}
                  {s.id === current ? " · open" : ""}
                </span>
              </button>
              <button
                className="mr-1 mt-1.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-sm text-faint opacity-0 hover:bg-border hover:text-bright focus-visible:opacity-100 group-hover:opacity-100 disabled:hidden"
                aria-label={`Delete conversation: ${s.title}`}
                title="Delete conversation"
                disabled={busy && s.id === current}
                onClick={() => void remove(s)}
              >
                <Trash2 size={13} strokeWidth={1.75} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
