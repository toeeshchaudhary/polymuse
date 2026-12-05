# Graftcode in Polymuse

**What would Polymuse be without Graftcode?** It would need its own cross-language runtime bridge, function
exposure mechanism, client generator and invocation layer. Graftcode provides all of that, so Polymuse is only
the authoring, composition, orchestration and debugging layer.

For the code-level manual workflow — how a plain method becomes a node in every supported language,
how to connect an existing MCP server, and the JSON-text convention — see
[`CREATING-NODES.md`](CREATING-NODES.md). Graftcode is the hosting/discovery layer; you do not write
Graftcode-specific code to create a node.

## Roles

| Graftcode piece | Used for | Where in Polymuse |
|---|---|---|
| **Gateway (`gg`)** | Hosts each project module unchanged, one Gateway per module | `apps/desktop/src/main/gateways.ts` (IDE), `scripts/start-services.*` (web) |
| **MCP** (`/mcp`) | Runtime discovery (`tools/list`) and invocation (`tools/call`) of every exposed static method | `packages/integrations/src/mcp/*` |
| **Generated Grafts** | Typed caller packages, invoked over Hypertube | `apps/execution-host/src/grafts.ts`, `GraftInvocationAdapter` |
| **Vision** (`/GV`) | Source of truth for Graft package names, exports and `GraftConfig` | `graft.config.example.json` |
| **Project key** | Stable MCP and registry URLs across Gateway restarts | `GC_PROJECT_KEY` (env only) |

## Verified against Graftcode Gateway 1.5.2

Everything in this section was observed on a real `gg` 1.5.2 (Windows x64), not taken from docs. All seven
module templates (Python, TypeScript, JavaScript, Java, C#, PHP, Ruby) are created, built, hosted and called
end to end by `apps/desktop/scripts/smoke.mjs`. Toolchains used: Python 3.13, Zulu JDK 11, .NET SDK 11
(building `net8.0`), PHP 8.6 ZTS, Ruby 4.0.

**Command line**

- Boolean flags need `=`: `--GSMU=0`, not `--GSMU 0`.
- `--runtime python|nodejs|jvm|netcore|php|ruby`. `--modules` is the `.py` file (Python), `package.json` (Node)
  or a `.jar` (JVM).
- MCP is served at `/mcp` on **both** `--port` and `--httpPort`. The httpPort sends `access-control-allow-origin: *`.
  `gg` binds `0.0.0.0`; keep it on trusted networks.
- Run `gg` with its working directory **outside** the module folder. It writes a `.graftcode/` cache into cwd and
  its analyser copies the module folder; a cache inside the module crashes Python analysis
  (`NameError: OptExcInfo`). The IDE uses `<project>/.polymuse/run/<module>/`.
- First start takes 30–60 s (runtime extraction); later starts take ~5–15 s.

**Per runtime**

| Runtime | Requirement | What happens without it |
|---|---|---|
| Python | `pyproject.toml` next to the module | "No metadata source found" |
| Python | Type hints on parameters | Parameters arrive undefined |
| Node | **`<main>.d.ts` next to package.json `main`** (`dist/index.js` → `dist/index.d.ts`) | Gateway starts and serves **zero tools** |
| Node | No `Intl` in the embedded Node | `Intl is not defined` (format numbers by hand) |
| JVM | Compile with `javac -parameters` | Parameters are named `arg0`, `arg1`… |
| JVM | `Implementation-Version` in the jar manifest | "Package version could not be determined" |
| .NET | A **SDK** to build (`dotnet --list-sdks` non-empty); `--modules` is the built `.dll` | A runtime-only `dotnet` first on PATH can't build |
| .NET | `<ImplicitUsings>enable</ImplicitUsings>` if the code uses LINQ (`Select`) without `using` | CS1061 at build |
| PHP | **Thread Safe** PHP; `HYPERTUBE_PHP_RUNTIME_PATH` = full path of `php8ts.dll` unless it is on the system library path | "Cannot use PHP library: php8ts.dll … Error 126" |
| PHP | `--modules` is the **folder**, with a `composer.json` | "Source package path … is not a directory" / "Cannot load or parse composer.json" |
| PHP | A **namespaced** class matching a `psr-4` autoload entry in composer.json | Tools are listed, but every call fails: "Class not found: unknown\Cls" |
| Ruby | Nothing extra: `--modules` is the `.rb` file | — |

The Node declaration only gates discovery: parameter and result types are still reflected from the JS, so every
Node parameter arrives untyped. The IDE generates the declaration by loading the built module and reflecting its
exported classes (`apps/desktop/src/main/node-declarations.ts`), for TypeScript and JavaScript modules alike.

**MCP behaviour**

- Tool names are bare method names (`calculate_average`); bare-name `tools/call` works without `--mcpBaseClass`.
- Results come back in `structuredContent.value`.
- `ping` answers `{"status":"ok"}`. The MCP SDK's `client.ping()` validates against a strict empty schema and
  throws, so Polymuse pings with a permissive result schema (`packages/integrations/src/mcp/client.ts`).
- **MCP carries scalars only.** `int`→`integer`, `float`→`number`, `bool`→`boolean`. Untyped, `str` and `list`
  parameters are all advertised as `{"type":["string","integer","number"]}`; arrays arrive as (pretty-printed)
  JSON text; a `list` return value becomes `<unsupported value>`.

## Wire convention

Because of the last point, collections cross the wire as **JSON text in both directions**:

- Module code accepts a collection parameter as `str` and `json.loads` / `JSON.parse`s it, and returns collections
  as JSON strings. Every module template the IDE scaffolds shows the pattern.
- `encodeToolArguments` JSON-stringifies array/object inputs for parameters whose schema is scalar-only.
- `normalizeToolResult` unwraps `value`/`result` wrappers and decodes JSON-text arrays/objects, even from
  `str`-typed outputs. Strings that don't start with `[` or `{`, or don't parse, are never touched.

On the canvas these are ordinary arrays. Tests: `packages/integrations/tests/wire-convention.test.ts`.

## Not yet verified

- **Generated npm Graft path (Hypertube).** Needs a Gateway started with GSMU upload and a project key. The host
  calls `pkg[export][method](...positionalArgs)` and applies `graftConfig` to an exported `GraftConfig` if present;
  adjust `export` in the config to match Vision. If it fails, everything still runs over MCP.

## Why there's an execution host (and why it doesn't violate "no APIs")

Browsers can't load npm Graft packages and may be blocked by Gateway CORS. The host is a **generic** WebSocket
bridge with a fixed set of methods (`mcp.connect / listTools / callTool`, `graft.invoke`). It has no
per-function endpoints and no knowledge of any business function. In the desktop IDE it runs inside the Electron
main process on a random localhost port. Adding a new Python function needs zero changes to Polymuse.
