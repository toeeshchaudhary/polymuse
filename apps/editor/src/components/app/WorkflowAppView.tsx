import { useEffect, useMemo, useRef } from "react";
import { Maximize2, Minimize2, Play, Rocket, Square, Workflow } from "lucide-react";
import type { FunctionDefinition } from "@polymuse/core";
import { functions } from "../../lib/runtime";
import { cx } from "../../lib/ui";
import { useDeploy } from "../../stores/deploy";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { useWorkspace, type PMNode } from "../../stores/workspace";
import { OutputView } from "../nodes/OutputView";
import { ValueEditor } from "../nodes/ValueEditor";
import { StateGlyph } from "../sidebar/StateGlyph";

const I = { size: 14, strokeWidth: 1.75 };

/** Nodes of one role, in the app's chosen order, else top-to-bottom then left-to-right. */
function pick(nodes: PMNode[], role: "input" | "output", order?: string[]) {
  const withDef = nodes
    .map((n) => ({ n, def: functions.resolve(n.data.functionId) }))
    .filter((x): x is { n: PMNode; def: FunctionDefinition } => x.def?.role === role && !x.n.data.config.disabled);
  if (order?.length) {
    const byId = new Map(withDef.map((x) => [x.n.id, x]));
    return order.map((id) => byId.get(id)).filter((x): x is { n: PMNode; def: FunctionDefinition } => !!x);
  }
  return withDef.sort((a, b) => a.n.position.y - b.n.position.y || a.n.position.x - b.n.position.x);
}

/**
 * The open workflow as an app: its input blocks become a form, Run runs the workflow,
 * and its output blocks show the results. Same data as the canvas; nothing is copied.
 */
export function WorkflowAppView() {
  useRuntime((s) => s.fnTick);
  const nodes = useWorkspace((s) => s.nodes);
  const name = useWorkspace((s) => s.name);
  const app = useWorkspace((s) => s.app);
  const setParameter = useWorkspace((s) => s.setParameter);
  const checkpoint = useWorkspace((s) => s.checkpoint);
  const selectOnly = useWorkspace((s) => s.selectOnly);
  const results = useRuntime((s) => s.results);
  const running = useRuntime((s) => s.running);
  const runStatus = useRuntime((s) => s.runStatus);
  const duration = useRuntime((s) => s.lastDurationMs);
  const appView = useUi((s) => s.appView);
  const setAppView = useUi((s) => s.setAppView);
  const openDeploy = useDeploy((s) => s.open);

  const inputs = useMemo(() => pick(nodes, "input", app?.inputs), [nodes, app?.inputs]);
  const outputs = useMemo(() => pick(nodes, "output", app?.outputs), [nodes, app?.outputs]);
  const failed = Object.values(results).find((r) => r.status === "failed");
  const failedNode = failed ? nodes.find((n) => n.id === failed.nodeId) : undefined;
  const title = app?.title || name;
  const run = () => void useRuntime.getState().run();

  // Auto-run on open, and again shortly after an input changes.
  const ranOnOpen = useRef(false);
  useEffect(() => {
    if (!app?.autoRun || ranOnOpen.current) return;
    ranOnOpen.current = true;
    run();
  }, [app?.autoRun]);
  const inputKey = JSON.stringify(inputs.map((x) => x.n.data.parameters));
  const firstKey = useRef(inputKey);
  useEffect(() => {
    if (!app?.autoRun || inputKey === firstKey.current) return;
    const t = setTimeout(() => !useRuntime.getState().running && run(), 600);
    return () => clearTimeout(t);
  }, [inputKey, app?.autoRun]);

  const status =
    running ? "Running…" : runStatus === "success" ? `Done in ${duration ?? 0} ms` : runStatus === "failed" || runStatus === "partial" ? "Something failed" : runStatus === "cancelled" ? "Stopped" : null;

  return (
    <div className="h-full overflow-y-auto bg-obsidian" aria-label={`${title} app`}>
      <div className={cx("mx-auto w-full px-8 pb-16 pt-8", appView === "full" ? "max-w-[1120px]" : "max-w-[1040px]")}>
        <header className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-light leading-[1.2] text-bright">{title}</h1>
            {app?.description && <p className="mt-1 max-w-[70ch] text-[13px] leading-[1.5] text-muted">{app?.description}</p>}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              className="flex h-[28px] items-center gap-1.5 rounded-sm px-2.5 text-[13px] text-muted hover:bg-hover hover:text-bright"
              onClick={() => setAppView(false)}
              title="Back to the blocks on the canvas"
            >
              <Workflow {...I} /> Edit workflow
            </button>
            <button
              className="flex h-[28px] items-center gap-1.5 rounded-sm px-2.5 text-[13px] text-muted hover:bg-hover hover:text-bright"
              onClick={() => void openDeploy({ kind: "workflow", name })}
              title="Put this workflow online as a page"
            >
              <Rocket {...I} /> Deploy
            </button>
            <button
              className="flex h-[28px] w-[28px] items-center justify-center rounded-sm text-muted hover:bg-hover hover:text-bright"
              onClick={() => setAppView(appView === "full" ? "tab" : "full")}
              aria-label={appView === "full" ? "Show the IDE" : "Full window"}
              title={appView === "full" ? "Show the IDE" : "Full window"}
            >
              {appView === "full" ? <Minimize2 {...I} /> : <Maximize2 {...I} />}
            </button>
          </div>
        </header>

        <div className="mt-7 grid gap-x-10 gap-y-8 md:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]">
          <section aria-labelledby="app-inputs-h" className="min-w-0">
            <h2 id="app-inputs-h" className="mb-3 text-[13px] font-semibold text-bright">
              Inputs
            </h2>
            {inputs.length === 0 ? (
              <p className="text-[13px] leading-[1.5] text-muted">This workflow takes no inputs. Press Run.</p>
            ) : (
              <div className="space-y-4">
                {inputs.map(({ n, def }) =>
                  def.parameters.map((p) => (
                    <div key={`${n.id}:${p.name}`}>
                      <label className="mb-1 block text-[12.5px] text-text">{n.data.label || def.displayName}</label>
                      <ValueEditor
                        type={p.type}
                        multiline={def.remoteName === "csv_input"}
                        value={n.data.parameters[p.name]}
                        onFocus={checkpoint}
                        onChange={(v) => setParameter(n.id, p.name, v)}
                      />
                    </div>
                  ))
                )}
              </div>
            )}
            <div className="mt-5 flex items-center gap-3">
              {running ? (
                <button className="flex h-[30px] items-center gap-1.5 rounded-sm bg-input px-3 text-[13px] text-bright hover:bg-border-strong" onClick={() => useRuntime.getState().cancel()}>
                  <Square size={12} strokeWidth={2} /> Stop
                </button>
              ) : (
                <button className="flex h-[30px] items-center gap-1.5 rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover" onClick={run} title="Run (Ctrl+Enter)">
                  <Play size={13} strokeWidth={2} /> Run
                </button>
              )}
              <span className="text-[12px] text-muted" role="status">
                {status}
              </span>
            </div>
            {failed && (
              <div role="alert" className="mt-4 flex gap-2 rounded-sm border border-border-strong px-3 py-2 text-[12.5px] leading-[1.45]">
                <StateGlyph state="error" label="Failed" size={13} />
                <div className="min-w-0">
                  <p className="text-bright">{failedNode?.data.label || "A block"} failed</p>
                  <p className="break-words text-muted">{failed.error?.message}</p>
                  <button
                    className="mt-1 text-[12px] text-text underline-offset-2 hover:text-bright hover:underline"
                    onClick={() => {
                      setAppView(false);
                      if (failedNode) selectOnly(failedNode.id);
                    }}
                  >
                    Show it in the workflow
                  </button>
                </div>
              </div>
            )}
          </section>

          <section aria-labelledby="app-outputs-h" className="min-w-0">
            <h2 id="app-outputs-h" className="mb-3 text-[13px] font-semibold text-bright">
              Results
            </h2>
            {outputs.length === 0 ? (
              <p className="text-[13px] leading-[1.5] text-muted">
                This workflow has no output blocks, so there's nothing to show here. Add an Output block on the canvas, or ask Muse to.
              </p>
            ) : (
              <div className="space-y-6">
                {outputs.map(({ n, def }) => {
                  const r = results[n.id];
                  return (
                    <figure key={n.id} className="min-w-0">
                      <figcaption className="mb-1.5 flex items-center gap-2 text-[12.5px] text-text">
                        {n.data.label || def.displayName}
                        {r?.status === "running" && <span className="text-faint">running…</span>}
                      </figcaption>
                      <div className="rounded-sm border border-border bg-panel p-3">
                        {r?.status === "success" ? (
                          <OutputView def={def} value={r.output} />
                        ) : (
                          <p className="py-6 text-center text-[12.5px] text-muted">{running ? "Working…" : r?.status === "blocked" ? "Didn't run: an earlier block failed." : "Press Run to see this."}</p>
                        )}
                      </div>
                    </figure>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
