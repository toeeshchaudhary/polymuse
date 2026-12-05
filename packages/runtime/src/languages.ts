/**
 * Per-language knowledge: module templates, toolchain checks, build steps and the
 * `--modules` target Graftcode Gateway is pointed at.
 *
 * Facts verified against real Graftcode Gateway 1.5.2 (see docs/GRAFTCODE.md):
 * - Python needs a pyproject.toml beside the module; gg hosts the .py file.
 * - Node is hosted via package.json; gg runs plain JS (its embedded Node has no Intl),
 *   so TypeScript is transpiled to CommonJS first (esbuild, bundled with the app).
 * - Node modules also need `<main>.d.ts` beside `main`, or gg serves zero tools. We
 *   generate it by reflection (node-declarations.ts) for both TS and JS.
 * - Java: compile with `javac -parameters` (else parameters arrive as arg0…) and put
 *   `Implementation-Version` in the jar manifest (gg refuses unversioned jars).
 * - MCP carries scalars only: collections arrive as JSON text and are returned as
 *   JSON text. Every template shows the pattern.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LanguageInfo, ModuleLanguage, ModuleManifest, GatewayRuntime } from "@polymuse/ide-protocol";
import { writeNodeDeclarations } from "./node-declarations";

export interface LanguageSpec {
  id: ModuleLanguage;
  label: string;
  runtime: GatewayRuntime;
  extension: string;
  verified: boolean;
  /** Returns null when available, else what is missing. */
  check(): Promise<{ ok: boolean; detail: string }>;
  /** Files to create for a new module, keyed by module-relative path. */
  scaffold(name: string): { entry: string; className: string; files: Record<string, string> };
  /** Build before hosting; throws with compiler output on failure. */
  build?(moduleDir: string, log: (line: string) => void, ctx?: BuildContext): Promise<void>;
  /** Absolute path gg's `--modules` should point at. */
  target(moduleDir: string, m: ModuleManifest): string;
  /** Changes to these module-relative paths never trigger a rebuild. */
  ignore: RegExp;
  /** Extra environment for the gg process (e.g. the PHP runtime library, a module's venv). */
  env?(moduleDir: string, ctx?: BuildContext): Promise<Record<string, string>>;
}

export interface BuildContext {
  /**
   * A per-module folder outside the module (e.g. <project>/.polymuse/venvs/<module>) for
   * installed packages. Never inside the module: Gateway copies the module folder to a temp
   * directory on every start, so a venv there would be copied (hundreds of MB) each time.
   */
  envDir: string;
}

/**
 * In a packaged app esbuild lives in app.asar.unpacked; point it at the platform binary
 * explicitly so its own resolver never has to look inside the asar.
 */
function pinEsbuildBinary() {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (process.env.ESBUILD_BINARY_PATH || !resources) return;
  const bin = path.join(
    resources,
    "app.asar.unpacked",
    "node_modules",
    "@esbuild",
    `${process.platform}-${process.arch}`,
    process.platform === "win32" ? "esbuild.exe" : path.join("bin", "esbuild")
  );
  if (existsSync(bin)) process.env.ESBUILD_BINARY_PATH = bin;
}

function exec(cmd: string, args: string[], cwd?: string, timeout = 120_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(new Error(String(stderr || stdout || err.message).trim()), { stdout, stderr }));
      else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

async function probe(cmd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await exec(cmd, args, undefined, 10_000);
    return (stdout || stderr).split(/\r?\n/)[0].trim();
  } catch {
    return null;
  }
}

/**
 * Windows: merge the user + machine PATH from the registry into this process, so a
 * toolchain installed while Polymuse is open (winget, scoop, installers) is found
 * without restarting the app. Entries already present keep their order.
 */
export async function refreshPath(): Promise<void> {
  if (process.platform !== "win32") return;
  const read = async (key: string) => {
    try {
      const { stdout } = await exec("reg", ["query", key, "/v", "Path"], undefined, 5_000);
      const m = /Path\s+REG_(?:EXPAND_)?SZ\s+(.*)/i.exec(stdout);
      return m ? m[1].trim().replace(/%([^%]+)%/g, (_, v: string) => process.env[v] ?? `%${v}%`).split(";") : [];
    } catch {
      return [];
    }
  };
  const extra = [
    ...(await read("HKCU\\Environment")),
    ...(await read("HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"))
  ];
  const norm = (p: string) => p.toLowerCase().replace(/\\$/, "");
  const have = new Set((process.env.PATH ?? "").split(";").map(norm));
  const add = extra.filter((p) => p && !have.has(norm(p)));
  if (add.length) process.env.PATH = [process.env.PATH, ...add].filter(Boolean).join(";");
}

/** Every `cmd` executable on PATH, in PATH order. */
function whichAll(cmd: string): string[] {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  const out: string[] = [];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    for (const ext of exts) {
      const f = path.join(dir, cmd + ext);
      if (dir && existsSync(f) && !out.includes(f)) out.push(f);
    }
  }
  return out;
}

/**
 * A dotnet that has an SDK. Machines often have a runtime-only dotnet first on PATH
 * (Program Files) and the SDK elsewhere (scoop, ~/.dotnet), so take the first with SDKs.
 */
let dotnetCache: { path: string; sdk: string } | null | undefined;
async function findDotnet(force = false): Promise<{ path: string; sdk: string } | null> {
  if (dotnetCache !== undefined && !force) return dotnetCache;
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  const exe = process.platform === "win32" ? "dotnet.exe" : "dotnet";
  const candidates = [
    process.env.DOTNET_ROOT ? path.join(process.env.DOTNET_ROOT, exe) : "",
    ...whichAll("dotnet"),
    path.join(home, "scoop", "apps", "dotnet-sdk", "current", exe),
    path.join(home, ".dotnet", exe)
  ].filter((c) => !!c && existsSync(c));
  for (const c of [...new Set(candidates)]) {
    try {
      const { stdout } = await exec(c, ["--list-sdks"], undefined, 15_000);
      const sdk = stdout.trim().split(/\r?\n/).pop()?.split(" ")[0];
      if (sdk) return (dotnetCache = { path: c, sdk });
    } catch {
      /* not usable */
    }
  }
  return (dotnetCache = null);
}

/** The real php binary and whether it is the thread-safe build gg's launcher needs. */
async function phpInfo(): Promise<{ binary: string; zts: boolean; version: string } | null> {
  try {
    const { stdout } = await exec("php", ["-r", "echo PHP_BINARY, '|', PHP_ZTS, '|', PHP_VERSION;"], undefined, 10_000);
    const [binary, zts, version] = stdout.trim().split("|");
    return binary ? { binary, zts: zts === "1", version } : null;
  } catch {
    return null;
  }
}

/** "risk-engine" → "RiskEngine"; "python_tools" → "PythonTools" */
export function pascal(name: string): string {
  return name
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("") || "Module";
}

/** "risk-engine" → "risk_engine" */
function snake(name: string): string {
  return name.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase() || "module";
}

function walk(dir: string, ext: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (n.endsWith(ext)) out.push(p);
  }
  return out;
}

const javaBin = (tool: string) => {
  const home = process.env.JAVA_HOME;
  const exe = process.platform === "win32" ? `${tool}.exe` : tool;
  return home && existsSync(path.join(home, "bin", exe)) ? path.join(home, "bin", exe) : tool;
};

/**
 * Python packages: a module lists them in pyproject.toml `dependencies` (or requirements.txt)
 * and they are installed into the module's own virtualenv (BuildContext.envDir) before it starts. gg runs the system
 * Python, so the venv's site-packages reach it through PYTHONPATH. That works where a global
 * `pip install` is refused (PEP 668 distros such as Arch, Debian, Homebrew).
 */
export function pythonDependencies(moduleDir: string): { list: string[]; requirements: string | null } {
  const req = path.join(moduleDir, "requirements.txt");
  const requirements = existsSync(req) ? req : null;
  const list: string[] = [];
  const pyproject = path.join(moduleDir, "pyproject.toml");
  if (existsSync(pyproject)) {
    const text = readFileSync(pyproject, "utf8");
    // The [project] table's dependencies array; enough TOML for what scaffolds and Muse write.
    const m = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(text.slice(Math.max(0, text.indexOf("[project]"))));
    if (m) for (const q of m[1].matchAll(/["']([^"']+)["']/g)) list.push(q[1].trim());
  }
  return { list: list.filter(Boolean), requirements };
}

function venvSitePackages(venv: string): string | null {
  const win = path.join(venv, "Lib", "site-packages");
  if (existsSync(win)) return win;
  const lib = path.join(venv, "lib");
  if (!existsSync(lib)) return null;
  const py = readdirSync(lib).find((d) => d.startsWith("python"));
  return py && existsSync(path.join(lib, py, "site-packages")) ? path.join(lib, py, "site-packages") : null;
}

async function pythonCommand(): Promise<string> {
  for (const c of process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"]) {
    if (await probe(c, ["--version"])) return c;
  }
  throw new Error("Python 3 not found on PATH. Install it from python.org.");
}

const installing = new Map<string, Promise<void>>();

async function installPython(dir: string, venv: string, log: (line: string) => void): Promise<void> {
  const deps = pythonDependencies(dir);
  if (!deps.list.length && !deps.requirements) return;
  const stampInput = JSON.stringify([deps.list, deps.requirements ? readFileSync(deps.requirements, "utf8") : ""]);
  const stamp = createHash("sha256").update(stampInput).digest("hex");
  const stampFile = path.join(venv, ".polymuse-deps");
  if (existsSync(stampFile) && readFileSync(stampFile, "utf8") === stamp) return;
  if (!existsSync(venv)) {
    log("Creating a virtualenv for this module's packages…");
    await exec(await pythonCommand(), ["-m", "venv", venv], dir, 180_000);
  }
  const vpy = process.platform === "win32" ? path.join(venv, "Scripts", "python.exe") : path.join(venv, "bin", "python");
  const args = ["-m", "pip", "install", "--disable-pip-version-check", "-q", ...deps.list, ...(deps.requirements ? ["-r", deps.requirements] : [])];
  log(`Installing ${[...deps.list, ...(deps.requirements ? ["requirements.txt"] : [])].join(", ")} (first time can take a few minutes)…`);
  await exec(vpy, args, dir, 15 * 60_000);
  writeFileSync(stampFile, stamp);
  log("Packages installed.");
}

const python: LanguageSpec = {
  id: "python",
  label: "Python",
  runtime: "python",
  extension: "py",
  verified: true,
  async check() {
    const v = (await probe("python", ["--version"])) ?? (await probe("python3", ["--version"])) ?? (await probe("py", ["--version"]));
    return v ? { ok: true, detail: v } : { ok: false, detail: "Python 3 not found on PATH. Install it from python.org." };
  },
  scaffold(name) {
    const mod = snake(name);
    const cls = pascal(name);
    return {
      entry: `${mod}.py`,
      className: cls,
      files: {
        "pyproject.toml": `[project]\nname = "${name}"\nversion = "0.1.0"\nrequires-python = ">=3.10"\ndependencies = []\n`,
        [`${mod}.py`]: `"""${cls}: plain Python, hosted by Graftcode Gateway.

Every public @staticmethod becomes a node in Polymuse. Annotate every parameter.
Collections cross the wire as JSON text: parse them with json.loads and return
them with json.dumps (declared as str). Scalars (int, float, bool, str) pass as is.
"""

import json


class ${cls}:
    @staticmethod
    def add(a: float, b: float) -> float:
        """Sum of two numbers."""
        return a + b

    @staticmethod
    def scale(values: str, factor: float) -> str:
        """Multiply every value in a JSON array by factor. Returns a JSON array."""
        items = json.loads(values) if isinstance(values, str) else values
        return json.dumps([float(v) * factor for v in items])
`
      }
    };
  },
  build(dir, log, ctx) {
    const venv = ctx?.envDir ?? path.join(dir, ".venv");
    // A watcher restart and an explicit restart can overlap: never run two pips on one venv.
    const run = (installing.get(venv) ?? Promise.resolve()).catch(() => undefined).then(() => installPython(dir, venv, log));
    installing.set(venv, run);
    return run;
  },
  async env(dir, ctx): Promise<Record<string, string>> {
    const site = venvSitePackages(ctx?.envDir ?? path.join(dir, ".venv"));
    if (!site) return {};
    const prior = process.env.PYTHONPATH;
    return { PYTHONPATH: prior ? `${site}${path.delimiter}${prior}` : site };
  },
  target: (dir, m) => path.join(dir, m.entry),
  ignore: /(^|\/)(__pycache__|\.venv|venv|\.graftcode)(\/|$)/
};

function nodeScaffold(name: string, ts: boolean) {
  const cls = pascal(name);
  const body = `/**
 * ${cls}: plain ${ts ? "TypeScript" : "JavaScript"}, hosted by Graftcode Gateway.
 *
 * Every public static method becomes a node in Polymuse. Collections cross the wire as
 * JSON text: parse with JSON.parse and return JSON.stringify(...). Gateway's embedded
 * Node has no Intl, so format numbers by hand.
 */
${ts ? "export " : ""}class ${cls} {
  /** Sum of two numbers. */
  static add(a${ts ? ": number" : ""}, b${ts ? ": number" : ""})${ts ? ": number" : ""} {
    return Number(a) + Number(b);
  }

  /** Multiply every value in a JSON array by factor. Returns a JSON array. */
  static scale(values${ts ? ": string" : ""}, factor${ts ? ": number" : ""})${ts ? ": string" : ""} {
    const items${ts ? ": number[]" : ""} = typeof values === "string" ? JSON.parse(values) : values;
    return JSON.stringify(items.map((v) => Number(v) * Number(factor)));
  }
}
${ts ? "" : `\nmodule.exports = { ${cls} };\n`}`;
  return {
    entry: ts ? "src/index.ts" : "index.js",
    className: cls,
    files: {
      "package.json": JSON.stringify(
        { name, version: "0.1.0", private: true, main: ts ? "dist/index.js" : "index.js", description: `${cls}, hosted by Graftcode Gateway` },
        null,
        2
      ) + "\n",
      [ts ? "src/index.ts" : "index.js"]: body
    }
  };
}

const typescript: LanguageSpec = {
  id: "typescript",
  label: "TypeScript",
  runtime: "nodejs",
  extension: "ts",
  verified: true,
  async check() {
    return { ok: true, detail: "Transpiled by Polymuse (esbuild); runs on Gateway's embedded Node" };
  },
  scaffold: (name) => nodeScaffold(name, true),
  async build(dir, log) {
    pinEsbuildBinary();
    const esbuild = await import("esbuild");
    const entries = walk(path.join(dir, "src"), ".ts").filter((f) => !f.endsWith(".d.ts"));
    if (!entries.length) throw new Error("No .ts files under src/");
    const res = await esbuild.build({
      entryPoints: entries,
      outdir: path.join(dir, "dist"),
      outbase: path.join(dir, "src"),
      format: "cjs",
      platform: "node",
      target: "node18",
      sourcemap: false,
      logLevel: "silent"
    });
    for (const w of res.warnings) log(`warning: ${w.text}`);
    log(`transpiled ${entries.length} file(s) → dist/`);
    log(`declarations → ${await writeNodeDeclarations(dir)}`);
  },
  target: (dir) => path.join(dir, "package.json"),
  ignore: /(^|\/)(dist|node_modules|\.graftcode)(\/|$)/
};

const javascript: LanguageSpec = {
  ...typescript,
  id: "javascript",
  label: "JavaScript",
  extension: "js",
  async build(dir, log) {
    log(`declarations → ${await writeNodeDeclarations(dir)}`);
  },
  async check() {
    return { ok: true, detail: "Runs on Gateway's embedded Node" };
  },
  scaffold: (name) => nodeScaffold(name, false),
  // The generated declaration must not trigger another rebuild.
  ignore: /(^|\/)(node_modules|\.graftcode)(\/|$)|\.d\.ts$/
};

const java: LanguageSpec = {
  id: "java",
  label: "Java",
  runtime: "jvm",
  extension: "java",
  verified: true,
  async check() {
    const v = await probe(javaBin("javac"), ["-version"]);
    return v ? { ok: true, detail: v } : { ok: false, detail: "A JDK (javac + jar) is required. Install Temurin or Zulu 11+ and set JAVA_HOME." };
  },
  scaffold(name) {
    const cls = pascal(name);
    const pkg = snake(name).replace(/_/g, "");
    return {
      entry: `src/${pkg}/${cls}.java`,
      className: `${pkg}.${cls}`,
      files: {
        [`src/${pkg}/${cls}.java`]: `package ${pkg};

/**
 * ${cls}: plain Java, hosted by Graftcode Gateway.
 *
 * Every public static method becomes a node in Polymuse. Collections cross the wire
 * as JSON text (a String like "[1,2,3]"); return them as JSON text too.
 */
public class ${cls} {
    /** Sum of two numbers. */
    public static double add(double a, double b) {
        return a + b;
    }

    /** Multiply every value in a JSON array by factor. Returns a JSON array. */
    public static String scale(String values, double factor) {
        StringBuilder out = new StringBuilder("[");
        String body = values.replace("[", "").replace("]", "").trim();
        if (!body.isEmpty()) {
            String[] parts = body.split(",");
            for (int i = 0; i < parts.length; i++) {
                if (i > 0) out.append(',');
                out.append(Double.parseDouble(parts[i].trim()) * factor);
            }
        }
        return out.append(']').toString();
    }
}
`
      }
    };
  },
  async build(dir, log) {
    const sources = walk(path.join(dir, "src"), ".java");
    if (!sources.length) throw new Error("No .java files under src/");
    const out = path.join(dir, "build", "classes");
    mkdirSync(out, { recursive: true });
    await exec(javaBin("javac"), ["-parameters", "-d", out, ...sources], dir);
    log(`compiled ${sources.length} file(s)`);
    const manifest = path.join(dir, "build", "MANIFEST.MF");
    writeFileSync(manifest, `Manifest-Version: 1.0\nImplementation-Title: ${path.basename(dir)}\nImplementation-Version: 0.1.0\n`);
    await exec(javaBin("jar"), ["cfm", path.join(dir, "build", `${path.basename(dir)}.jar`), manifest, "-C", out, "."], dir);
    log(`packaged build/${path.basename(dir)}.jar`);
  },
  target: (dir) => path.join(dir, "build", `${path.basename(dir)}.jar`),
  ignore: /(^|\/)(build|\.graftcode)(\/|$)/
};

const csharp: LanguageSpec = {
  id: "csharp",
  label: "C# (.NET)",
  runtime: "netcore",
  extension: "cs",
  verified: true,
  async check() {
    const d = await findDotnet(true);
    return d
      ? { ok: true, detail: `.NET SDK ${d.sdk}` }
      : { ok: false, detail: "The .NET SDK is required (a runtime alone can't build). Install it from dot.net, or: scoop install dotnet-sdk" };
  },
  scaffold(name) {
    const cls = pascal(name);
    return {
      entry: `${cls}.cs`,
      className: `${cls}Module.${cls}`,
      files: {
        [`${cls}.csproj`]: `<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n    <AssemblyName>${cls}</AssemblyName>\n    <Version>0.1.0</Version>\n    <Nullable>enable</Nullable>\n    <ImplicitUsings>enable</ImplicitUsings>\n  </PropertyGroup>\n</Project>\n`,
        [`${cls}.cs`]: `namespace ${cls}Module;

/// ${cls}: plain C#, hosted by Graftcode Gateway. Public static methods become nodes.
/// Collections cross the wire as JSON text.
public static class ${cls}
{
    /// Sum of two numbers.
    public static double Add(double a, double b) => a + b;

    /// Multiply every value in a JSON array by factor. Returns a JSON array.
    public static string Scale(string values, double factor)
    {
        var items = System.Text.Json.JsonSerializer.Deserialize<double[]>(values) ?? [];
        return System.Text.Json.JsonSerializer.Serialize(items.Select(v => v * factor));
    }
}
`
      }
    };
  },
  async build(dir, log) {
    const d = await findDotnet();
    if (!d) throw new Error("No .NET SDK found. Install one from dot.net, then restart the Gateway.");
    await exec(d.path, ["build", "-c", "Release", "-o", path.join(dir, "build")], dir, 300_000);
    log("dotnet build → build/");
  },
  target(dir) {
    const proj = readdirSync(dir).find((f) => f.endsWith(".csproj"));
    return path.join(dir, "build", `${proj ? proj.replace(/\.csproj$/, "") : path.basename(dir)}.dll`);
  },
  ignore: /(^|\/)(bin|obj|build|\.graftcode)(\/|$)/
};

const php: LanguageSpec = {
  id: "php",
  label: "PHP",
  runtime: "php",
  extension: "php",
  verified: true,
  async check() {
    const p = await phpInfo();
    if (!p) return { ok: false, detail: "PHP 8 (Thread Safe build) is required. Install it and put php on PATH, e.g. scoop install php." };
    if (!p.zts)
      return { ok: false, detail: `PHP ${p.version} is the Non-Thread-Safe build. Graftcode Gateway loads php8ts.dll, so install the Thread Safe (ZTS) build.` };
    return { ok: true, detail: `PHP ${p.version} (Thread Safe)` };
  },
  scaffold(name) {
    const cls = pascal(name);
    return {
      entry: `${cls}.php`,
      className: `${cls}Module\\${cls}`,
      files: {
        "composer.json":
          JSON.stringify(
            {
              name: `polymuse/${name}`,
              description: `${cls}, hosted by Graftcode Gateway`,
              version: "0.1.0",
              type: "library",
              autoload: { "psr-4": { [`${cls}Module\\`]: "" } }
            },
            null,
            2
          ) + "\n",
        [`${cls}.php`]: `<?php
namespace ${cls}Module;

/**
 * ${cls}: plain PHP, hosted by Graftcode Gateway. Public static methods become nodes.
 * Keep the namespace and composer.json's psr-4 entry in step: Gateway loads classes
 * through them. Collections cross the wire as JSON text.
 */
class ${cls}
{
    /** Sum of two numbers. */
    public static function add(float $a, float $b): float
    {
        return $a + $b;
    }

    /** Multiply every value in a JSON array by factor. Returns a JSON array. */
    public static function scale(string $values, float $factor): string
    {
        return json_encode(array_map(fn ($v) => $v * $factor, json_decode($values, true)));
    }
}
`
      }
    };
  },
  // gg analyses PHP as a composer package: point it at the folder, not a file.
  target: (dir) => dir,
  ignore: /(^|\/)(vendor|\.graftcode)(\/|$)/,
  async env(): Promise<Record<string, string>> {
    const p = await phpInfo();
    const dll = p ? path.join(path.dirname(p.binary), "php8ts.dll") : "";
    return dll && existsSync(dll) ? { HYPERTUBE_PHP_RUNTIME_PATH: dll.replace(/\\/g, "/") } : {};
  }
};

const ruby: LanguageSpec = {
  id: "ruby",
  label: "Ruby",
  runtime: "ruby",
  extension: "rb",
  verified: true,
  async check() {
    const v = await probe("ruby", ["--version"]);
    return v ? { ok: true, detail: v } : { ok: false, detail: "Ruby 3 is required. Install it and put ruby on PATH." };
  },
  scaffold(name) {
    const cls = pascal(name);
    return {
      entry: `${snake(name)}.rb`,
      className: cls,
      files: {
        [`${snake(name)}.rb`]: `require "json"

# ${cls}: plain Ruby, hosted by Graftcode Gateway. Class methods become nodes.
class ${cls}
  # Sum of two numbers.
  def self.add(a, b)
    a.to_f + b.to_f
  end

  # Multiply every value in a JSON array by factor. Returns a JSON array.
  def self.scale(values, factor)
    JSON.generate(JSON.parse(values).map { |v| v.to_f * factor.to_f })
  end
end
`
      }
    };
  },
  target: (dir, m) => path.join(dir, m.entry),
  ignore: /(^|\/)(vendor|\.graftcode)(\/|$)/
};

export const LANGUAGES: Record<ModuleLanguage, LanguageSpec> = { python, typescript, javascript, java, csharp, php, ruby };

let checkCache: LanguageInfo[] | null = null;

export async function languageInfo(force = false): Promise<LanguageInfo[]> {
  if (checkCache && !force) return checkCache;
  await refreshPath();
  checkCache = await Promise.all(
    Object.values(LANGUAGES).map(async (l) => {
      const c = await l.check();
      return { id: l.id, label: l.label, runtime: l.runtime, extension: l.extension, verified: l.verified, available: c.ok, detail: c.detail };
    })
  );
  return checkCache;
}
