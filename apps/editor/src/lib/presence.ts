import type { AppActivity } from "@polymuse/ide-protocol";
import { CANVAS_TAB, useEditor } from "../stores/editor";
import { useProject } from "../stores/project";
import { useRuntime } from "../stores/runtime";
import { useUi } from "../stores/ui";
import { desktop } from "./desktop";

const base = (p: string | null) => (p ? (p.split("/").pop() ?? p).replace(/\.polymuse\.json$/, "") : null);

/** What the user is looking at, for the Discord status. The main process decides what to show. */
function current(): AppActivity {
  const { active, workflowPath } = useEditor.getState();
  const project = useProject.getState().project;
  const appOpen = useUi.getState().appView;
  const preview = active.startsWith("preview:");
  const view: AppActivity["view"] = !project ? "welcome" : appOpen || preview ? "app" : active === CANVAS_TAB ? "workflow" : "code";
  return {
    view,
    workflow: preview ? active.slice("preview:".length) : base(workflowPath),
    file: view === "code" ? (active.split("/").pop() ?? null) : null,
    running: useRuntime.getState().running
  };
}

let wired = false;
export function wirePresence() {
  if (wired || !desktop) return;
  wired = true;
  let last = "";
  const push = () => {
    const a = current();
    const key = JSON.stringify(a);
    if (key === last) return;
    last = key;
    desktop!.app.activity(a);
  };
  useEditor.subscribe(push);
  useProject.subscribe(push);
  useRuntime.subscribe(push);
  useUi.subscribe(push);
  push();
}

/** Command-palette toggles. Returns a sentence for the toast. */
export async function toggleDiscord(key: "enabled" | "showNames"): Promise<string> {
  if (!desktop) return "";
  const cur = await desktop.app.discord();
  if (!cur.available) return "Discord status isn't available in this build (no Discord application ID).";
  const next = await desktop.app.setDiscord({ [key]: !cur[key] });
  if (key === "enabled") return next.enabled ? "Discord status on. Discord shows what you're doing in Polymuse." : "Discord status off.";
  return next.showNames ? "Discord status now shows project, workflow and file names." : "Discord status hides names again (languages only).";
}
