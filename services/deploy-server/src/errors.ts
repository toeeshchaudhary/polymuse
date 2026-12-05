/** Errors with a stable code, so the client can show one sentence and one fix. */
import type { DeployError, DeployErrorCode } from "@polymuse/deploy-client";

export class BuildError extends Error {
  constructor(
    readonly code: DeployErrorCode,
    message: string,
    readonly opts: { file?: string; line?: number; log?: string } = {}
  ) {
    super(message);
  }

  toJSON(): DeployError {
    return { code: this.code, message: this.message, ...this.opts };
  }
}

const tail = (lines: string[], n = 25) => lines.slice(-n).join("\n");

/** Turn npm's wall of text into the one line that matters. */
export function npmFailure(dir: string, lines: string[]): BuildError {
  const text = lines.join("\n");
  const tsc = /([\w./-]+\.tsx?)\((\d+),\d+\):\s*error\s+(TS\d+):\s*(.+)/.exec(text);
  if (tsc) {
    return new BuildError("tsc_error", `${tcsclean(tsc[4])} (${tcsclean(tsc[1])}:${tsc[2]})`, {
      file: rel(dir, tsc[1]),
      line: Number(tsc[2]),
      log: tail(lines)
    });
  }
  const missing = /Cannot find module '([^']+)'/.exec(text);
  if (missing) return new BuildError("npm_install_failed", `A package is missing: ${missing[1]}.`, { log: tail(lines) });
  if (/E404|404 Not Found|is not in this registry/i.test(text)) {
    const pkg = /'?(@?[\w./-]+)'?\s+is not in this registry|\bE404\b.*?'([^']+)'/.exec(text);
    return new BuildError("npm_install_failed", `A package couldn't be installed${pkg?.[1] ? `: ${pkg[1]}` : ""}.`, { log: tail(lines) });
  }
  if (/ERESOLVE|peer dep/i.test(text)) {
    return new BuildError("npm_install_failed", "Two packages need different versions of the same dependency.", { log: tail(lines) });
  }
  const errorLine =
    lines.filter((l) => /error/i.test(l) && !/^npm (error|ERR!)/i.test(l)).slice(-1)[0] ??
    lines.filter((l) => /error|ERR!/i.test(l)).slice(-1)[0];
  return new BuildError("npm_install_failed", clean(errorLine ?? "npm couldn't install the app's packages."), { log: tail(lines) });
}

function rel(dir: string, file: string): string {
  const p = file.startsWith("/") ? file : `${dir}/${file}`;
  const i = p.indexOf("/apps/");
  return i >= 0 ? p.slice(i + 1) : p.replace(dir.replace(/^\//, "") + "/", "");
}

function clean(s: string): string {
  return s.replace(/^\s*npm (error|ERR!)\s*/i, "").replace(/\s+$/, "");
}
const tcsclean = (s: string) => s.replace(/^error\s+/i, "").trim();
