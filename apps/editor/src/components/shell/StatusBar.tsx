import { AlertTriangle, CircleCheck, CircleX, Loader2, Plug, Rocket, Server, Unplug, XCircle } from "lucide-react";
import { host } from "../../lib/runtime";
import { isDesktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { CANVAS_TAB, useEditor } from "../../stores/editor";
import { useProject } from "../../stores/project";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";
import { useWorkspace } from "../../stores/workspace";
import { useProblems } from "../console/ProblemsPanel";
import { useDeploy } from "../../stores/deploy";
import { languageFor } from "../../lib/monaco-models";

const I = { size: 13, strokeWidth: 1.75 };

export function StatusBar() {
  const gateways = useProject((s) => s.gateways);
  const project = useProject((s) => s.project);
  const running = useRuntime((s) => s.running);
  const runStatus = useRuntime((s) => s.runStatus);
  const durationMs = useRuntime((s) => s.lastDurationMs);
  const dirty = useWorkspace((s) => s.revision !== s.savedRevision);
  const active = useEditor((s) => s.active);
  const showSide = useUi((s) => s.showSide);
  const setBottomTab = useUi((s) => s.setBottomTab);
  const report = useProblems();
  const errors = report.problems.filter((p) => p.severity === "error").length;
  const warnings = report.problems.filter((p) => p.severity === "warning").length;
  const hostState = useRuntime((s) => s.hostState);
  const deployments = useDeploy((s) => s.deployments);
  const deployBusy = useDeploy((s) => s.busy);
  const openDeploy = useDeploy((s) => s.open);
  const deployed = deployments.filter((d) => d.status === "live");

  const list = Object.values(gateways);
  const up = list.filter((g) => g.status === "running").length;
  const busy = list.some((g) => g.status === "building" || g.status === "starting" || g.status === "restarting");
  const failed = list.some((g) => g.status === "failed");

  const item = "flex h-full items-center gap-1.5 px-2 hover:bg-white/10";

  return (
    <footer className="flex h-[22px] shrink-0 items-center border-t border-border bg-panel text-[12px] text-muted" aria-label="Status bar">
      {isDesktop && project && (
        <button className={item} onClick={() => showSide("services")} title="Graftcode Gateways">
          {busy ? <Loader2 {...I} className="animate-spin" /> : failed ? <XCircle {...I} className="text-error" /> : <Server {...I} />}
          <span className="tabular">
            {up}/{list.length} Gateways
          </span>
        </button>
      )}
      <button className={item} onClick={() => setBottomTab("problems")} title="Problems">
        <CircleX {...I} className={errors ? "text-error" : undefined} />
        <span className="tabular">{errors}</span>
        <AlertTriangle {...I} className={cx("ml-1", warnings ? "text-warn" : undefined)} />
        <span className="tabular">{warnings}</span>
      </button>
      <span className={cx(item, "hover:bg-transparent")} title={`Execution host: ${host.url}`}>
        {hostState === "open" ? <Plug {...I} /> : <Unplug {...I} className="text-warn" />}
        {hostState === "open" ? "Host" : hostState === "connecting" ? "Host connecting…" : "Host offline"}
      </span>

      {isDesktop && project && (deployed.length > 0 || deployBusy) && (
        <button className={item} onClick={() => void openDeploy()} title={deployBusy ? "Deploying" : `${deployed.length} live deployment${deployed.length === 1 ? "" : "s"}`}>
          {deployBusy ? <Loader2 {...I} className="animate-spin" /> : <Rocket {...I} className="text-success" />}
          <span className="tabular">{deployBusy ? "Deploying…" : `${deployed.length} live`}</span>
        </button>
      )}

      <div className="flex-1" />

      {running ? (
        <span className={cx(item, "hover:bg-transparent")}>
          <Loader2 {...I} className="animate-spin" /> Running…
        </span>
      ) : runStatus && runStatus !== "running" ? (
        <button className={item} onClick={() => setBottomTab("terminal")} title="Open the run trace">
          {runStatus === "success" ? (
            <CircleCheck {...I} className="text-success" />
          ) : runStatus === "partial" ? (
            <AlertTriangle {...I} className="text-warn" />
          ) : (
            <XCircle {...I} className="text-error" />
          )}
          <span>
            {runStatus === "success" ? "Run succeeded" : runStatus === "partial" ? "Partial run" : runStatus === "cancelled" ? "Run cancelled" : "Run failed"}
            {durationMs !== undefined ? ` · ${durationMs} ms` : ""}
          </span>
        </button>
      ) : null}
      {!project && isDesktop ? null : active === CANVAS_TAB ? (
        <span className="px-2">{dirty ? "Unsaved changes" : "Saved"}</span>
      ) : (
        <span className="px-2">{languageFor(active)}</span>
      )}
    </footer>
  );
}
