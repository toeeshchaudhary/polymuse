import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface Settings {
  /** User-chosen gg executable; null = auto-detect. */
  ggPath: string | null;
  lastProject: string | null;
  recentProjects: string[];
  discord: { enabled: boolean; showNames: boolean };
  /** Self-hosted deploy server. The token stays in the main process. */
  deploy: { url: string; token: string };
}

const DEFAULTS: Settings = {
  ggPath: null,
  lastProject: null,
  recentProjects: [],
  discord: { enabled: true, showNames: false },
  deploy: { url: "", token: "" }
};

function file() {
  return path.join(app.getPath("userData"), "settings.json");
}

let cache: Settings | null = null;

export function getSettings(): Settings {
  if (cache) return cache;
  try {
    const saved = JSON.parse(readFileSync(file(), "utf8")) as Partial<Settings>;
    cache = {
      ...DEFAULTS,
      ...saved,
      discord: { ...DEFAULTS.discord, ...saved.discord },
      deploy: { ...DEFAULTS.deploy, ...saved.deploy }
    };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch };
  cache = next;
  const f = file();
  if (!existsSync(path.dirname(f))) mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

export function rememberProject(root: string) {
  const recent = [root, ...getSettings().recentProjects.filter((p) => p !== root)].slice(0, 10);
  updateSettings({ lastProject: root, recentProjects: recent });
}
