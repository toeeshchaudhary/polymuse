import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, ChevronRight, Eye, FileCode2, History, Maximize2, MessageSquarePlus, PanelsTopLeft, Settings2, Square, Undo2, Workflow } from "lucide-react";
import type { MuseCall, MuseItem } from "@polymuse/ide-protocol";
import { analyze, summarize } from "../viz/analyze";
import { Visualize } from "../viz/Visualize";
import { desktop } from "../../lib/desktop";
import { openFileTab } from "../../lib/monaco-models";
import { cx } from "../../lib/ui";
import { openWorkflowFile } from "../../lib/project-actions";
import { askMuse, formatTokens, museConfigured, useMuse, wireMuse } from "../../stores/muse";
import { useEditor } from "../../stores/editor";
import { useWorkspace } from "../../stores/workspace";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { SideHeader, SideIconButton } from "../sidebar/SideHeader";
import { StateGlyph } from "../sidebar/StateGlyph";
import { MuseHistory } from "./MuseHistory";
import { MuseSettingsForm } from "./MuseSettingsForm";
import { MuseText } from "./MuseText";

const I = { size: 14, strokeWidth: 1.75 };

const EXAMPLES = [
  "Find the unusual payments in a list of amounts, then give the whole batch a risk score from 0 to 100. Show it as a workflow.",
  "Convert temperatures from Celsius to Fahrenheit and show the results as a table.",
  "Check whether a bank account number (IBAN) is valid."
];

function Label({ children }: { children: React.ReactNode }) {
  return <div className="!mb-1 pt-2 text-[12px] font-semibold leading-[1.2] text-bright first:pt-0">{children}</div>;
}

/** `detect_outliers(list of 15, 1.5) → [45000, 75, 12]`: values summarised, never raw escaped JSON. */
function CallTitle({ call, failed }: { call: MuseCall; failed: boolean }) {
  const args = Object.values(call.args).map((v) => summarize(v, 28));
  return (
    <>
      <span className="font-mono text-[12px] text-bright">{call.fn}</span>
      <span className="text-muted">({args.join(", ")})</span>
      {failed ? (
        <span className="text-error"> failed</span>
      ) : "result" in call ? (
        <>
          <span className="text-faint"> → </span>
          <span className="text-text">{summarize(call.result, 48)}</span>
        </>
      ) : null}
    </>
  );
}

function CallDetail({ call, detail }: { call: MuseCall; detail?: string }) {
  const entries = Object.entries(call.args);
  const inline = (v: unknown) => {
    const s = analyze(v);
    return s.kind === "scalar" || s.kind === "empty";
  };
  return (
    <div className="mb-1.5 ml-[22px] mt-1 space-y-2.5 rounded-sm border border-border bg-obsidian/60 px-2.5 py-2">
      {entries.length > 0 && (
        <section>
          <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted">Inputs</h4>
          <dl className="space-y-1.5">
            {entries.map(([k, v]) => (
              <div key={k} className={cx(inline(v) && "flex items-baseline gap-2")}>
                <dt className="shrink-0 font-mono text-[11.5px] text-muted">{k}</dt>
                <dd className="min-w-0">{inline(v) ? <span className="break-words font-mono text-[12px] text-bright">{summarize(v, 200)}</span> : <Visualize value={v} prefer="table" />}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {"result" in call && (
        <section>
          <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted">Result</h4>
          <Visualize value={call.result} prefer={analyze(call.result).kind === "records" ? "table" : undefined} />
        </section>
      )}
      {detail && <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[1.5] text-error">{detail}</pre>}
    </div>
  );
}

function ToolRow({ item }: { item: Extract<MuseItem, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
  const glyph = item.status === "running" ? "busy" : item.status === "ok" ? "ok" : "error";
  const label = item.status === "running" ? "Running" : item.status === "ok" ? "Done" : "Failed";
  const call = item.call;
  const expandable = !!item.detail || !!call;
  // Plots show straight away, like a notebook cell; everything else waits for a click.
  const resultKind = call && "result" in call ? analyze(call.result).kind : null;
  const plot = resultKind === "image" || resultKind === "plotly" ? call!.result : undefined;
  return (
    <li className="pm-item-in text-[12.5px]">
      <button
        className="flex w-full items-start gap-1.5 rounded-sm px-1 py-[3px] text-left text-text hover:bg-hover disabled:hover:bg-transparent"
        onClick={() => setOpen((v) => !v)}
        disabled={!expandable}
        aria-expanded={expandable ? open : undefined}
      >
        <ChevronRight size={12} strokeWidth={2} aria-hidden className={cx("mt-[3px] shrink-0 text-faint transition-transform", open && "rotate-90", !expandable && "invisible")} />
        <span className="mt-[2px] shrink-0">
          <StateGlyph state={glyph} label={label} size={13} />
        </span>
        <span className={cx("min-w-0 break-words leading-[1.45]", item.status === "error" && !call && "text-bright")}>
          {call ? <CallTitle call={call} failed={item.status === "error"} /> : item.title}
        </span>
      </button>
      {open && call && <CallDetail call={call} detail={item.status === "error" ? item.detail : undefined} />}
      {open && !call && item.detail && (
        <pre className="mb-1 ml-[22px] mt-0.5 max-h-[320px] overflow-auto whitespace-pre-wrap break-words rounded-sm border border-border bg-obsidian px-2 py-1.5 font-mono text-[11.5px] leading-[1.5] text-text">
          {item.detail}
        </pre>
      )}
      {!open && plot !== undefined && (
        <div className="mb-1 ml-[22px] mt-1">
          <Visualize value={plot} />
        </div>
      )}
    </li>
  );
}

function Approval({ item }: { item: Extract<MuseItem, { kind: "approval" }> }) {
  return (
    <div className="rounded border border-border-strong bg-slate px-2.5 py-2 text-[12.5px]">
      <p className="whitespace-pre-wrap text-bright">{item.message}</p>
      {item.status === "pending" ? (
        <div className="mt-2 flex gap-1.5">
          <button className="rounded-sm bg-accent px-2.5 py-1 text-[12px] text-white hover:bg-accent-hover" onClick={() => desktop?.muse.approve(item.id, true)}>
            Allow
          </button>
          <button className="rounded-sm border border-border-strong px-2.5 py-1 text-[12px] text-text hover:bg-hover" onClick={() => desktop?.muse.approve(item.id, false)}>
            Deny
          </button>
        </div>
      ) : (
        <p className={cx("mt-1 text-[12px]", item.status === "allowed" ? "text-success" : "text-muted")}>{item.status === "allowed" ? "Allowed" : "Denied"}</p>
      )}
    </div>
  );
}

function Changes({ item, latest }: { item: Extract<MuseItem, { kind: "changes" }>; latest: boolean }) {
  const busy = useMuse((s) => s.busy);
  const notify = useRuntime((s) => s.notify);
  const setReviewTurn = useMuse((s) => s.setReviewTurn);
  const setMuseFocus = useUi((s) => s.setMuseFocus);
  const shown = item.files.filter((f) => f !== "polymuse.json");
  const isWorkflow = (f: string) => f.endsWith(".polymuse.json");
  return (
    <div className="rounded border border-border-strong text-[12.5px]">
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-1.5">
        <span className="flex-1 text-bright">
          {item.undone ? "Changes undone" : `Changed ${shown.length} file${shown.length === 1 ? "" : "s"}`}
        </span>
        {!item.undone && latest && (
          <button
            className="flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-muted hover:bg-hover hover:text-bright"
            title="See exactly what changed, line by line"
            onClick={() => setReviewTurn(item.turn)}
          >
            <Eye {...I} /> Review
          </button>
        )}
        {!item.undone && latest && (
          <button
            className="flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-muted hover:bg-hover hover:text-bright disabled:opacity-40"
            disabled={busy}
            title="Restore every file this turn changed"
            onClick={() => void desktop?.muse.undoTurn(item.turn).catch((e) => notify(e instanceof Error ? e.message : String(e), "error"))}
          >
            <Undo2 {...I} /> Undo turn
          </button>
        )}
      </div>
      <ul className={cx("py-1", item.undone && "opacity-50")}>
        {shown.map((f) => (
          <li key={f}>
            <button
              className="flex w-full items-center gap-1.5 px-2.5 py-[2px] text-left text-text hover:bg-hover disabled:hover:bg-transparent"
              disabled={item.undone}
              onClick={() => {
                setMuseFocus(false);
                void (isWorkflow(f) ? openWorkflowFile(f) : openFileTab(f)).catch(() => notify(`${f} no longer exists`, "error"));
              }}
              title={isWorkflow(f) ? `Open ${f} on the canvas` : f}
            >
              {isWorkflow(f) ? (
                <Workflow size={13} strokeWidth={1.75} className="shrink-0 text-accent-text" />
              ) : (
                <FileCode2 size={13} strokeWidth={1.75} className="shrink-0 text-muted" />
              )}
              <span className="min-w-0 truncate">{f}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Groups consecutive tool rows so they read as one block of activity. */
function Transcript({ items }: { items: MuseItem[] }) {
  const lastChanges = [...items].reverse().find((i) => i.kind === "changes")?.id;
  const out: React.ReactNode[] = [];
  // Speaker labels only where the speaker changes: one "Muse" heads a whole run of text and tool rows.
  let speaker: "user" | "muse" | null = null;
  const head = (who: "user" | "muse", key: string) => {
    if (speaker === who) return;
    speaker = who;
    out.push(<Label key={`label-${key}`}>{who === "user" ? "You" : "Muse"}</Label>);
  };
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    head(it.kind === "user" ? "user" : "muse", it.id);
    if (it.kind === "tool") {
      const group: Extract<MuseItem, { kind: "tool" }>[] = [];
      while (i < items.length && items[i].kind === "tool") group.push(items[i++] as Extract<MuseItem, { kind: "tool" }>);
      i--;
      out.push(
        <ul key={group[0].id} className="-mx-1">
          {group.map((g) => (
            <ToolRow key={g.id} item={g} />
          ))}
        </ul>
      );
      continue;
    }
    if (it.kind === "user")
      out.push(
        <p key={it.id} className="pm-item-in whitespace-pre-wrap text-[13px] leading-[1.5] text-text">
          {it.text}
        </p>
      );
    else if (it.kind === "assistant")
      out.push(
        <div key={it.id} className="pm-item-in text-[13px] leading-[1.55] text-text">
          <MuseText text={it.text.trim()} />
          {it.streaming && <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-bright" aria-hidden />}
        </div>
      );
    else if (it.kind === "approval") out.push(<Approval key={it.id} item={it} />);
    else if (it.kind === "changes") out.push(<Changes key={it.id} item={it} latest={it.id === lastChanges} />);
    else if (it.kind === "error")
      out.push(
        <p key={it.id} role={it.text === "Stopped." ? undefined : "alert"} className={cx("text-[12.5px]", it.text === "Stopped." ? "text-muted" : "text-error")}>
          {it.text}
        </p>
      );
  }
  return <>{out}</>;
}

/** `side`: the side-bar panel. `focus`: Muse fills the window, IDE hidden. */
export function MusePanel({ variant = "side" }: { variant?: "side" | "focus" }) {
  const focus = variant === "focus";
  const usage = useMuse((s) => s.usage);
  const setMuseFocus = useUi((s) => s.setMuseFocus);
  const items = useMuse((s) => s.items);
  const busy = useMuse((s) => s.busy);
  const settings = useMuse((s) => s.settings);
  const showSettings = useMuse((s) => s.showSettings);
  const setShowSettings = useMuse((s) => s.setShowSettings);
  const reload = useMuse((s) => s.reload);
  const notify = useRuntime((s) => s.notify);
  const sideWidth = useUi((s) => s.sideWidth);
  const setSideWidth = useUi((s) => s.setSideWidth);
  const [draft, setDraft] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    wireMuse();
    void reload();
    if (!focus && sideWidth < 360) setSideWidth(380);
    input.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items]);

  const configured = museConfigured(settings);
  const formOpen = showSettings || (settings !== null && !configured);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy || !desktop) return;
    setDraft("");
    stick.current = true;
    void askMuse(t).catch((e) => notify(e instanceof Error ? e.message : String(e), "error"));
  };

  return (
    <div className={cx("flex h-full min-h-0 flex-col", focus && "mx-auto w-full max-w-[760px]")}>
      {focus && (
        <div className="flex shrink-0 items-center gap-2 pt-3">
          <span className="flex-1" />
          <button
            className="flex h-[26px] items-center gap-1.5 rounded-sm border border-border-strong px-2.5 text-[12.5px] text-text hover:bg-hover hover:text-bright"
            onClick={() => setMuseFocus(false)}
            title="Files, canvas, terminal: everything Muse built, in the full editor"
          >
            <PanelsTopLeft {...I} /> Show the IDE
          </button>
        </div>
      )}
      <SideHeader title="Muse">
        {!focus && (
          <SideIconButton label="Full-window Muse" onClick={() => setMuseFocus(true)}>
            <Maximize2 {...I} />
          </SideIconButton>
        )}
        <SideIconButton label={historyOpen ? "Back to the conversation" : "Conversation history"} onClick={() => setHistoryOpen(!historyOpen)}>
          <History {...I} />
        </SideIconButton>
        <SideIconButton
          label="New conversation"
          disabled={busy || !items.length}
          onClick={() => {
            setHistoryOpen(false);
            void desktop?.muse.reset().then(reload);
          }}
        >
          <MessageSquarePlus {...I} />
        </SideIconButton>
        <SideIconButton label="Muse settings" onClick={() => setShowSettings(!showSettings)}>
          <Settings2 {...I} />
        </SideIconButton>
      </SideHeader>

      {formOpen ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          <MuseSettingsForm onDone={() => setShowSettings(false)} canClose={configured} />
        </div>
      ) : historyOpen ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-1">
          <MuseHistory
            onOpened={() => {
              stick.current = true;
              setHistoryOpen(false);
            }}
          />
        </div>
      ) : (
        <>
          <div
            ref={scroller}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 pb-3 pt-1"
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
            aria-live="polite"
            aria-busy={busy}
          >
            {items.length === 0 ? (
              <div className={cx("pt-2 text-[13px] leading-[1.55] text-muted", focus && "pt-[12vh]")}>
                {focus && <p className="mb-3 text-[22px] font-light leading-[1.25] text-bright">What should it do?</p>}
                <p className="text-text">Say it in plain words, like you'd explain it to a colleague. You don't need to know how to code.</p>
                <p className="mt-2">
                  Muse writes the small programs that do the work, tests each one, and lays them out as connected blocks you can run and change.
                </p>
                <p className="mb-2 mt-4 text-[12px] font-semibold text-bright">Try one</p>
                <ul className="-mx-2 space-y-0.5">
                  {EXAMPLES.map((ex) => (
                    <li key={ex}>
                      <button className="w-full rounded-sm px-2 py-1.5 text-left text-[12.5px] text-text hover:bg-hover" onClick={() => send(ex)}>
                        {ex}
                      </button>
                    </li>
                  ))}
                </ul>
                <MuseHistory limit={4} onOpened={() => (stick.current = true)} />
              </div>
            ) : (
              <Transcript items={items} />
            )}
          </div>

          <form
            className="shrink-0 border-t border-border p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            <MuseSees />
            <div className="rounded border border-border-strong bg-slate focus-within:border-accent">
              <textarea
                ref={input}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(draft);
                  } else if (e.key === "Escape" && busy) desktop?.muse.stop();
                }}
                rows={3}
                placeholder={busy ? "Muse is working… (Esc to stop)" : "Describe what you want…"}
                aria-label="Message Muse"
                className="block max-h-[200px] min-h-[64px] w-full resize-y bg-transparent px-2.5 py-2 text-[13px] leading-[1.45] text-bright placeholder:text-faint focus:outline-none"
              />
              <div className="flex items-center gap-2 px-2 pb-1.5">
                <button
                  type="button"
                  className="min-w-0 truncate text-[11.5px] text-muted hover:text-bright"
                  title="Muse settings"
                  onClick={() => setShowSettings(true)}
                >
                  {settings?.model || "No model"} · {settings?.autonomy === "ask" ? "Ask before edits" : "Auto-edit"}
                </button>
                {usage.promptTokens + usage.completionTokens > 0 && (
                  <span
                    className="shrink-0 text-[11.5px] tabular-nums text-faint"
                    title={`This conversation: ${usage.promptTokens.toLocaleString()} sent, ${usage.completionTokens.toLocaleString()} received${usage.estimated ? " (estimated: the provider doesn't report usage)" : ""}`}
                  >
                    {formatTokens(usage)}
                  </span>
                )}
                <span className="flex-1" />
                {busy ? (
                  <button type="button" className="flex h-[26px] items-center gap-1 rounded-sm border border-border-strong px-2 text-[12px] text-bright hover:bg-hover" onClick={() => desktop?.muse.stop()}>
                    <Square size={11} strokeWidth={2.25} /> Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!draft.trim()}
                    className="flex h-[26px] w-[26px] items-center justify-center rounded-sm bg-accent text-white hover:bg-accent-hover disabled:bg-slate disabled:text-faint"
                    aria-label="Send"
                    title="Send (Enter)"
                  >
                    <ArrowUp size={15} strokeWidth={2.25} />
                  </button>
                )}
              </div>
            </div>
          </form>
        </>
      )}
    </div>
  );
}

/** The context sent with each message: the open workflow and the selected blocks. */
function MuseSees() {
  const path = useEditor((s) => s.workflowPath);
  const selected = useWorkspace((s) => s.nodes.filter((n) => n.selected).length);
  if (!path) return null;
  const name = path.replace(/^.*\//, "").replace(/\.polymuse\.json$|\.json$/, "");
  return (
    <div className="mb-1.5 flex items-center gap-1 px-0.5 text-[11.5px] text-faint" title="Sent with your message so Muse knows what “this” means">
      <Eye size={12} strokeWidth={1.75} aria-hidden />
      <span className="truncate">
        Muse sees: {name}
        {selected > 0 && ` · ${selected} selected block${selected === 1 ? "" : "s"}`}
      </span>
    </div>
  );
}
