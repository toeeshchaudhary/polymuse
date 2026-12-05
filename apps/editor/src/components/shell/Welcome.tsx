import { useEffect, useState } from "react";
import { ArrowUp, ChevronRight, Folder, FolderOpen, FolderPlus } from "lucide-react";
import type { SupportedLanguage } from "@polymuse/core";
import { MuseSettingsForm } from "../muse/MuseSettingsForm";
import { askMuse, museConfigured, useMuse, wireMuse } from "../../stores/muse";
import { useUi } from "../../stores/ui";
import { createSampleProject, openProjectDialog, openProjectPath } from "../../lib/project-actions";
import { LANG_COLOR, LANG_LABEL } from "../../lib/ui";
import { useProject } from "../../stores/project";
import { useRuntime } from "../../stores/runtime";
import { Mark } from "./Mark";

const I = { size: 16, strokeWidth: 1.75 };

const sectionTitle = "mb-2 text-[13px] font-semibold text-bright";

/** Shown in the desktop app when no project is open: the work on the left, the primer on the right. */
export function Welcome() {
  const recent = useProject((s) => s.recent);
  const notify = useRuntime((s) => s.notify);
  const run = (fn: () => Promise<unknown>) => () => void fn().catch((e) => notify(e instanceof Error ? e.message : String(e), "error"));

  return (
    <main className="h-full overflow-y-auto bg-obsidian">
      <div className="mx-auto grid w-full max-w-[1040px] gap-x-16 gap-y-12 px-10 pb-16 pt-[clamp(40px,9vh,96px)] lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="flex items-center gap-3.5">
            <Mark size={34} className="shrink-0 text-bright" />
            <div>
              <h1 className="text-[26px] font-light leading-[1.15] text-bright">Polymuse</h1>
              <p className="text-[13.5px] text-muted">Different languages. One canvas.</p>
            </div>
          </header>

          <MusePrompt />

          <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <section aria-labelledby="start-h">
              <h2 id="start-h" className={sectionTitle}>
                Start
              </h2>
              <ul className="-mx-2 space-y-px">
                <Action icon={<FolderOpen {...I} />} label="Open folder…" hint="Any folder becomes a project" onClick={run(openProjectDialog)} />
                <Action icon={<FolderPlus {...I} />} label="Open the sample project" hint="ML training, a REST API, scheduled jobs and a full-stack app" onClick={run(createSampleProject)} />
              </ul>
            </section>

            <section aria-labelledby="recent-h" className="min-w-0">
              <h2 id="recent-h" className={sectionTitle}>
                Recent
              </h2>
              {recent.length === 0 ? (
                <p className="text-[13px] leading-[1.5] text-muted">Projects you open show up here.</p>
              ) : (
                <ul className="-mx-2 space-y-px">
                  {recent.slice(0, 6).map((r) => {
                    const parts = r.split(/[\\/]/).filter(Boolean);
                    const name = parts.pop() ?? r;
                    return (
                      <li key={r}>
                        <button className="group flex w-full items-center gap-2.5 rounded-sm px-2 py-[5px] text-left hover:bg-hover" onClick={run(() => openProjectPath(r))} title={r}>
                          <Folder size={15} strokeWidth={1.75} className="shrink-0 text-muted group-hover:text-text" />
                          <span className="shrink-0 text-[13px] text-bright">{name}</span>
                          <span className="min-w-0 truncate text-[12px] text-faint">{parts.join("\\")}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>

        <Primer />
      </div>
    </main>
  );
}

function Action({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint: string; onClick: () => void }) {
  return (
    <li>
      <button className="group flex w-full items-start gap-2.5 rounded-sm px-2 py-1.5 text-left hover:bg-hover" onClick={onClick}>
        <span className="mt-px shrink-0 text-muted group-hover:text-text">{icon}</span>
        <span className="min-w-0">
          <span className="block text-[13px] text-bright">{label}</span>
          <span className="block text-[12px] leading-[1.45] text-muted">{hint}</span>
        </span>
      </button>
    </li>
  );
}

const STEPS = [
  ["Describe it", "Say what you need in plain words, like “flag unusual payments and score the batch”."],
  ["Muse writes the parts", "Each job becomes a small, tested program called a function. Muse picks the language."],
  ["Connect the blocks", "Functions appear as blocks. Wires carry one block's result into the next."],
  ["Run it", "Press Run and watch the values move. Change a number and run again."]
] as const;

const GLOSSARY = [
  ["Function", "One small job. It takes inputs and gives back a result."],
  ["Module", "A folder of functions in one language."],
  ["Workflow", "Blocks wired together on the canvas, saved as a file."],
  ["Gateway", "The engine that runs a module so its functions can be called. Polymuse starts it for you."]
] as const;

const LANGS: SupportedLanguage[] = ["python", "typescript", "javascript", "java", "csharp", "php", "ruby"];

/** The concept for people who don't code, kept out of the way of people who do. */
function Primer() {
  return (
    <aside aria-labelledby="primer-h" className="text-pretty text-[12.5px] leading-[1.55] lg:border-l lg:border-border lg:pl-8">
      <h2 id="primer-h" className={sectionTitle}>
        New here?
      </h2>
      <ol className="space-y-3">
        {STEPS.map(([title, body], i) => (
          <li key={title} className="grid grid-cols-[18px_1fr] gap-x-1.5">
            <span className="pt-px text-right tabular-nums text-faint">{i + 1}.</span>
            <span>
              <span className="block text-text">{title}</span>
              <span className="block text-muted">{body}</span>
            </span>
          </li>
        ))}
      </ol>

      <details className="group mt-5 border-t border-border pt-3">
        <summary className="-mx-1 flex cursor-pointer list-none items-center gap-1 rounded-sm px-1 py-0.5 text-text hover:text-bright [&::-webkit-details-marker]:hidden">
          <ChevronRight size={13} strokeWidth={2} className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-90" />
          Words you'll see
        </summary>
        <dl className="mt-2 space-y-2 pl-[18px]">
          {GLOSSARY.map(([term, def]) => (
            <div key={term}>
              <dt className="text-text">{term}</dt>
              <dd className="text-muted">{def}</dd>
            </div>
          ))}
        </dl>
      </details>

      <div className="mt-5 border-t border-border pt-3">
        <p className="mb-2 text-text">Mix any of these in one workflow</p>
        <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-muted">
          {LANGS.map((l) => (
            <li key={l} className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: LANG_COLOR[l] }} />
              {LANG_LABEL[l]}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

/** Short chip label → the full prompt it fills in. */
const EXAMPLES = [
  ["Temperature table", "Convert a list of Celsius temperatures to Fahrenheit and show the results as a table."],
  ["Score payments", "Find the unusual payments in a list of amounts, then give the whole batch a risk score from 0 to 100. Show it as a workflow."],
  ["Check an IBAN", "Check whether a bank account number (IBAN) is valid."],
  ["Loan calculator app", "Build me a loan calculator app: I enter the amount, yearly interest rate and number of years; show the monthly payment, the total interest, and an interactive chart of the balance paid down over time."]
] as const;

/** "Describe what you want": Muse creates the project and builds it. The non-coder front door. */
function MusePrompt() {
  const settings = useMuse((s) => s.settings);
  const busy = useMuse((s) => s.busy);
  const items = useMuse((s) => s.items);
  const notify = useRuntime((s) => s.notify);
  const [text, setText] = useState("");
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    wireMuse();
  }, []);
  const configured = museConfigured(settings);
  const last = [...items].reverse().find((i) => i.kind === "tool" || i.kind === "assistant" || i.kind === "error");

  const submit = (value = text) => {
    const t = value.trim();
    if (!t || busy) return;
    if (!configured) {
      setText(t);
      return setSetup(true);
    }
    useUi.setState({ sideView: "muse", sideOpen: true, museFocus: true });
    setText("");
    void askMuse(t).catch((e) => notify(e instanceof Error ? e.message : String(e), "error"));
  };

  const status = busy && last ? (last.kind === "tool" ? last.title : last.kind === "error" ? last.text : "Muse is thinking…") : configured ? "Muse writes it, tests it and lays it out as blocks." : "Muse needs an AI model first. Setting it up takes a minute.";

  return (
    <section className="mt-9" aria-labelledby="muse-h">
      <h2 id="muse-h" className={sectionTitle}>
        Describe what you want
      </h2>
      <form
        className="rounded border border-border-strong bg-panel focus-within:border-accent"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          id="muse-input"
          rows={3}
          aria-label="Describe the functions you want Muse to build"
          aria-describedby="muse-status"
          placeholder="Plain words are fine. For example: a Python function that flags unusual payments and a TypeScript one that scores the batch"
          className="block w-full resize-none bg-transparent px-3 py-2.5 text-[13.5px] leading-[1.5] text-bright placeholder:text-faint focus:outline-none"
        />
        <div className="flex items-center gap-3 px-3 pb-2.5">
          <span id="muse-status" className="min-w-0 flex-1 truncate text-[12px] text-muted" role="status">
            {status}
          </span>
          {configured ? (
            <button type="submit" disabled={!text.trim() || busy} className="flex h-[28px] shrink-0 items-center gap-1.5 rounded-sm bg-accent px-3 text-[13px] text-white hover:bg-accent-hover disabled:bg-slate disabled:text-faint">
              Build with Muse <ArrowUp size={14} strokeWidth={2.25} />
            </button>
          ) : (
            <button type="button" onClick={() => setSetup((v) => !v)} aria-expanded={setup} className="h-[28px] shrink-0 rounded-sm border border-border-strong px-3 text-[13px] text-text hover:bg-hover hover:text-bright">
              Set up Muse
            </button>
          )}
        </div>
      </form>

      {setup && !configured ? (
        <div className="mt-3 rounded border border-border bg-panel px-4 pb-4">
          <MuseSettingsForm onDone={() => setSetup(false)} canClose />
        </div>
      ) : (
        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-1 gap-y-1 text-[12px]">
          <span className="mr-1 text-faint">Try</span>
          {EXAMPLES.map(([label, ex]) => (
            <button
              key={label}
              title={ex}
              type="button"
              disabled={busy}
              onClick={() => {
                setText(ex);
                document.getElementById("muse-input")?.focus();
              }}
              className="rounded-sm border border-border px-2 py-[3px] text-muted hover:border-border-strong hover:bg-hover hover:text-bright disabled:opacity-50"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
