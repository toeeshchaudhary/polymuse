import { useState } from "react";
import { Download, FileCode2, Play, Plus, RotateCw, ScrollText, Square } from "lucide-react";
import type { GatewayState, GatewayStatus } from "@polymuse/ide-protocol";
import { desktop, isDesktop, moduleServiceId } from "../../lib/desktop";
import { openFileTab } from "../../lib/monaco-models";
import { installGg } from "../../lib/project-actions";
import { services } from "../../lib/runtime";
import { LANG_COLOR, LANG_LABEL, ago } from "../../lib/ui";
import { useProject } from "../../stores/project";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { ServiceExplorer } from "./ServiceExplorer";
import { SideHeader, SideIconButton, SideSection } from "./SideHeader";
import { StateGlyph, type GlyphState } from "./StateGlyph";

const I = { size: 14, strokeWidth: 1.75 };

const GLYPH: Record<GatewayStatus, GlyphState> = {
  stopped: "idle",
  building: "busy",
  starting: "busy",
  restarting: "busy",
  running: "ok",
  failed: "error"
};
const LABEL: Record<GatewayStatus, string> = {
  stopped: "Stopped",
  building: "Building…",
  starting: "Starting…",
  restarting: "Restarting…",
  running: "Running",
  failed: "Failed"
};

/** Small status mark for a module's Gateway (used in the file explorer too). */
export function GatewayDot({ state }: { state: GatewayState }) {
  return <StateGlyph state={GLYPH[state.status]} label={`Gateway ${LABEL[state.status].toLowerCase()}`} size={13} />;
}

export function GatewaysView() {
  const [open, setOpen] = useState({ modules: true, external: true });
  const project = useProject((s) => s.project);
  const gateways = useProject((s) => s.gateways);
  const gg = useProject((s) => s.gg);
  const installing = useProject((s) => s.ggInstalling);
  const setNewModule = useUi((s) => s.setNewModuleDialog);
  const setBottomTab = useUi((s) => s.setBottomTab);
  const setOutputModule = useUi((s) => s.setOutputModule);
  const notify = useRuntime((s) => s.notify);
  useRuntime((s) => s.svcTick);

  const act = (fn: () => Promise<unknown> | undefined) => () => {
    void Promise.resolve(fn()).catch((e) => notify(e instanceof Error ? e.message : String(e), "error"));
  };
  const showLogs = (m: string) => {
    setOutputModule(m);
    setBottomTab("output");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SideHeader title="Services" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isDesktop && gg && !gg.path && (
          <div className="mx-3 mb-3 rounded border border-border-strong bg-obsidian p-3" role="status">
            <p className="text-[13px] text-bright">Graftcode Gateway isn't installed</p>
            <p className="mt-1 text-[12.5px] leading-[1.45] text-muted">
              Polymuse runs every module on its own Gateway (<code className="font-mono text-[12px]">gg</code>). Install the latest release for this system, or put{" "}
              <code className="font-mono text-[12px]">gg</code> on your PATH.
            </p>
            <button
              className="mt-2.5 flex h-[26px] w-full items-center justify-center gap-1.5 rounded-sm bg-accent text-[13px] text-white hover:bg-accent-hover disabled:opacity-60"
              disabled={!!installing}
              onClick={() => void installGg()}
            >
              <Download {...I} /> {installing ? "Installing…" : "Install Graftcode Gateway"}
            </button>
            {installing && <p className="mt-2 text-[12px] text-muted">{installing}</p>}
          </div>
        )}

        {isDesktop && project && (
          <SideSection
            title="Project modules"
            open={open.modules}
            onToggle={() => setOpen((o) => ({ ...o, modules: !o.modules }))}
            actions={
              <>
                <SideIconButton label="Start all Gateways" onClick={act(() => desktop?.gateways.startAll())}>
                  <Play {...I} />
                </SideIconButton>
                <SideIconButton label="New module" onClick={() => setNewModule(true)}>
                  <Plus {...I} />
                </SideIconButton>
              </>
            }
          >
            <ul className="pb-1">
              {project.manifest.modules.map((m) => {
                const g = gateways[m.name];
                const st = g?.status ?? "stopped";
                const svc = services.getStatus(moduleServiceId(m.name));
                const running = st === "running";
                const busy = st === "building" || st === "starting" || st === "restarting";
                return (
                  <li key={m.name} className="group px-3 py-1.5 hover:bg-hover" aria-label={`Module ${m.name}`}>
                    <div className="flex items-center gap-2">
                      <StateGlyph state={GLYPH[st]} label={`Gateway ${LABEL[st].toLowerCase()}`} />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-bright">{m.name}</span>
                      <span className="flex items-center gap-1 text-[11.5px] text-muted">
                        <span className="h-2 w-2 rounded-full" style={{ background: LANG_COLOR[m.language === "javascript" ? "javascript" : m.language] }} aria-hidden />
                        {LANG_LABEL[m.language]}
                      </span>
                    </div>
                    <div className="ml-[22px] mt-0.5 truncate text-[12px] text-muted">
                      {running
                        ? `${LABEL[st]} · ${g!.mcpUrl.replace(/^http:\/\//, "")}${svc.functionCount !== undefined ? ` · ${svc.functionCount} fn` : ""}`
                        : g
                          ? `${LABEL[st]}${g.status !== "stopped" ? ` · ${ago(g.since)}` : ""}`
                          : "Stopped"}
                    </div>
                    {st === "failed" && g?.error && <div className="ml-[22px] mt-0.5 line-clamp-4 text-[12px] leading-[1.4] text-error">{g.error}</div>}
                    <div className="ml-[16px] mt-1 hidden items-center gap-0.5 group-focus-within:flex group-hover:flex">
                      {running || busy ? (
                        <SideIconButton label="Stop Gateway" onClick={act(() => desktop?.gateways.stop(m.name))}>
                          <Square {...I} />
                        </SideIconButton>
                      ) : (
                        <SideIconButton label="Start Gateway" onClick={act(() => desktop?.gateways.start(m.name))}>
                          <Play {...I} />
                        </SideIconButton>
                      )}
                      <SideIconButton label="Restart Gateway" onClick={act(() => desktop?.gateways.restart(m.name))} disabled={busy}>
                        <RotateCw {...I} />
                      </SideIconButton>
                      <SideIconButton label="Show Gateway log" onClick={() => showLogs(m.name)}>
                        <ScrollText {...I} />
                      </SideIconButton>
                      <SideIconButton label="Open source" onClick={() => void openFileTab(`${m.dir}/${m.entry}`)}>
                        <FileCode2 {...I} />
                      </SideIconButton>
                    </div>
                  </li>
                );
              })}
              {project.manifest.modules.length === 0 && (
                <li className="px-4 py-2 text-[12.5px] leading-[1.45] text-muted">
                  No modules yet. A module is a folder of plain code in one language; each public static method becomes a node.
                  <button className="mt-2 flex h-[26px] w-full items-center justify-center gap-1.5 rounded-sm bg-accent text-[13px] text-white hover:bg-accent-hover" onClick={() => setNewModule(true)}>
                    <Plus {...I} /> New module
                  </button>
                </li>
              )}
            </ul>
          </SideSection>
        )}

        <SideSection title={isDesktop ? "External services" : "Connections"} open={open.external} onToggle={() => setOpen((o) => ({ ...o, external: !o.external }))}>
          <ServiceExplorer includeModules={!isDesktop} />
        </SideSection>

        {isDesktop && gg?.path && (
          <p className="truncate px-4 pb-3 pt-1 text-[11.5px] text-faint" title={gg.path}>
            gg {gg.version ?? ""} · {gg.source === "managed" ? "installed by Polymuse" : gg.path}
          </p>
        )}
      </div>
    </div>
  );
}
