import { Plug, Plus, RefreshCw, Trash2, Unplug } from "lucide-react";
import type { ServiceConnectionState } from "@polymuse/core";
import { connectService, disconnectService, discover, modeOf, services, syncGrafts, host } from "../../lib/runtime";
import { LANG_COLOR, LANG_LABEL } from "../../lib/ui";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { useWorkspace } from "../../stores/workspace";
import { StateGlyph, type GlyphState } from "./StateGlyph";
import { SideIconButton } from "./SideHeader";

const GLYPH: Record<ServiceConnectionState, GlyphState> = {
  disconnected: "idle",
  connecting: "busy",
  discovering: "busy",
  connected: "ok",
  degraded: "warn",
  failed: "error"
};
const LABEL: Record<ServiceConnectionState, string> = {
  disconnected: "Disconnected",
  connecting: "Connecting…",
  discovering: "Discovering…",
  connected: "Connected",
  degraded: "Degraded",
  failed: "Failed"
};
const I = { size: 14, strokeWidth: 1.75 };

/** MCP / Graft services that are not project modules (mod:*), plus "Connect service". */
export function ServiceExplorer({ includeModules = false }: { includeModules?: boolean }) {
  useRuntime((s) => s.svcTick);
  const workspaceServices = useWorkspace((s) => s.services);
  const removeFromWorkspace = useWorkspace((s) => s.removeService);
  const upsert = useWorkspace((s) => s.upsertService);
  const keep = (id: string) => includeModules || !id.startsWith("mod:");
  const list = services.list().filter((s) => keep(s.id));
  const ordered = [
    ...workspaceServices.filter((w) => keep(w.id)).map((w) => services.get(w.id) ?? w),
    ...list.filter((s) => !workspaceServices.some((w) => w.id === s.id))
  ];

  return (
    <div>
      <ul className="pb-1">
        {ordered.map((s) => {
          const st = services.getStatus(s.id);
          const inWorkspace = workspaceServices.some((w) => w.id === s.id);
          const live = st.state === "connected" || st.state === "degraded";
          return (
            <li key={s.id} className="group px-3 py-1.5 hover:bg-hover" aria-label={s.name}>
              <div className="flex items-center gap-2">
                <StateGlyph state={GLYPH[st.state]} label={LABEL[st.state]} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-bright">{s.name}</span>
                <span className="flex items-center gap-1 text-[11.5px] text-muted">
                  <span className="h-2 w-2 rounded-full" style={{ background: LANG_COLOR[s.language] }} aria-hidden />
                  {LANG_LABEL[s.language]}
                </span>
              </div>
              <div className="ml-[22px] mt-0.5 truncate text-[12px] text-muted" title={st.message}>
                {s.integration === "graft" ? "graft" : `${s.endpoint?.replace(/^https?:\/\//, "")}`}
                {st.functionCount !== undefined && ` · ${st.functionCount} fn`}
                {s.integration === "mcp" && modeOf(s) === "direct" && " · direct"}
              </div>
              {st.state === "failed" && st.message && <div className="ml-[22px] mt-0.5 line-clamp-3 text-[12px] text-error">{st.message}</div>}
              <div className="ml-[16px] mt-1 hidden items-center gap-0.5 group-focus-within:flex group-hover:flex">
                {s.integration === "mcp" ? (
                  <>
                    <SideIconButton label={live ? "Refresh functions" : "Connect"} onClick={() => void (live ? discover(s) : connectService(s))}>
                      {live ? <RefreshCw {...I} /> : <Plug {...I} />}
                    </SideIconButton>
                    {st.state !== "disconnected" && (
                      <SideIconButton label="Disconnect" onClick={() => void disconnectService(s.id)}>
                        <Unplug {...I} />
                      </SideIconButton>
                    )}
                  </>
                ) : (
                  <SideIconButton label="Reload Grafts" onClick={() => void host.request("graft.reload", {}).then(syncGrafts).catch(() => syncGrafts())}>
                    <RefreshCw {...I} />
                  </SideIconButton>
                )}
                {inWorkspace ? (
                  <SideIconButton
                    label="Remove from workflow"
                    onClick={() => {
                      void disconnectService(s.id, true);
                      removeFromWorkspace(s.id);
                    }}
                  >
                    <Trash2 {...I} />
                  </SideIconButton>
                ) : (
                  <SideIconButton label="Add to workflow" onClick={() => upsert(s)}>
                    <Plus {...I} />
                  </SideIconButton>
                )}
              </div>
            </li>
          );
        })}
        {ordered.length === 0 && <li className="px-4 py-2 text-[12.5px] text-muted">No external services. Connect any MCP endpoint, such as a Gateway on another machine.</li>}
      </ul>
      <div className="px-3 pb-3 pt-1">
        <button
          className="flex h-[26px] w-full items-center justify-center gap-1.5 rounded-sm bg-input text-[13px] text-text hover:bg-border-strong"
          onClick={() => useUi.getState().setConnectDialog(true)}
        >
          <Plus {...I} /> Connect MCP service
        </button>
      </div>
    </div>
  );
}
