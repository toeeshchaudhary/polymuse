# Creating nodes without Muse

Muse is optional. Every node on a Polymuse canvas is a **discovered function**, and the manual
workflow is intentionally smaller than writing Graftcode plumbing by hand: you write ordinary
methods, and Polymuse turns them into typed nodes.

This guide is the canonical reference for manual node creation. It covers the desktop IDE, the
browser/dev workspace, any existing MCP server, workflow files, generated Grafts and the built-in
native nodes.

> **The short version.** Add a public static method to a module, save, and it becomes a node. You
> do not write a REST endpoint, an MCP server, a JSON schema, a client or a node-registration call.

## Ways to create a node

| # | Route | Best for | What you write | Where the node comes from |
|---|---|---|---|---|
| 1 | **Project module** (desktop) | Your own functions; the normal path | Plain code in Python, TypeScript, JavaScript, Java, C#, PHP or Ruby | `gg` hosts the module → MCP `tools/list` → node |
| 2 | **Existing module / dev service** (repo) | Editing the bundled examples, or running the editor in a browser | A method in `services/*` plus a Gateway restart | Same MCP discovery path |
| 3 | **Any MCP server** | Reusing a service you already have, in any language | Nothing in Polymuse; only the endpoint URL | `tools/list` from that server |
| 4 | **Workflow file** | Versioning a graph, generating graphs, CI/headless runs | JSON with function references | References resolve against discovery at run time |
| 5 | **Generated Graft** (optional) | A typed caller package from Graftcode Vision | `graft.config.json` next to the host | Graft methods from the config or reflected from the package |
| 6 | **Native node** (maintainers) | Input/output/utility blocks built into Polymuse | `SPECS` in `packages/integrations/src/local/functions.ts` | In-process `local` adapter |

For normal product work, routes 1 and 3 are the ones to use. Route 6 is not needed for business
functions; route 5 is a transport option for the same functions, not a separate node language.

## 1. Add a function to a project module (recommended)

### The loop

1. **Create a module.** In the desktop app choose **New module** (`Ctrl+Shift+N`), a name and a
   language. Polymuse creates `modules/<name>/` from the language template and adds it to
   `polymuse.json`.
2. **Write a public static method.** Put it in the module's existing class. Annotate every
   parameter; return a concrete value.
3. **Save** (`Ctrl+S`). Polymuse builds the module if needed, restarts its Gateway, re-runs
   discovery, and re-binds existing nodes.
4. **Use the node.** Find it in **Functions**, drag it onto the canvas (or double-click it, or
   pick `Add <name>` in the command palette), connect inputs and press **Run** (`Ctrl+Enter`).

One module gets one Gateway, managed by Polymuse on free ports. A module with no `gg` installed is
not usable until Graftcode Gateway is installed from the Services view (or added to `PATH`).

### Python

```python
# modules/risk/risk.py
import json

class Risk:
    @staticmethod
    def score(value: float, limit: float = 100.0) -> float:
        """Share of the limit used, capped at 1.0."""
        return min(1.0, max(0.0, float(value) / float(limit)))

    @staticmethod
    def scale_all(values: str, factor: float) -> str:
        """values is a JSON array; the result is a JSON array."""
        items = json.loads(values) if isinstance(values, str) else values
        return json.dumps([float(v) * factor for v in items])
```

`score` becomes a node with `value: number` and `limit: number = 100`; `scale_all` becomes a node
with a `values` port and an array result on the canvas. The `str` in the signature is the wire
convention, not a user-facing type: Polymuse sends arrays as JSON text and decodes the JSON text
that comes back.

### TypeScript / JavaScript

```ts
// modules/risk/src/index.ts
export class Risk {
  /** Share of the limit used, capped at 1.0. */
  static score(value: number, limit = 100): number {
    return Math.min(1, Math.max(0, Number(value) / Number(limit)));
  }

  /** values is a JSON array; the result is a JSON array. */
  static scaleAll(values: string, factor: number): string {
    const items: number[] = typeof values === "string" ? JSON.parse(values) : values;
    return JSON.stringify(items.map((v) => Number(v) * Number(factor)));
  }
}
```

Polymuse builds TypeScript with esbuild into `dist/` and writes the `.d.ts` declaration that
Graftcode Gateway needs. For a JavaScript module, use `module.exports = { Risk }` and Polymuse
generates the declaration from the loaded module. Do not use `Intl` in a Node module: the
Gateway's embedded Node does not provide it.

### What makes a method a node

| Language | The method shape | Requirements | Polymuse build step |
|---|---|---|---|
| Python | `@staticmethod` on a class in the module file | `pyproject.toml` beside it; type hints on parameters | none |
| TypeScript | `static method` on an exported class | `package.json` `main` points at the compiled entry | esbuild → CommonJS, generated `.d.ts` |
| JavaScript | `static method` on a class, exported with `module.exports` | same as TypeScript | generated `.d.ts` |
| Java | `public static` method | compile with `javac -parameters`; versioned jar | `javac` + `jar` |
| C# | `public static` method | .NET **SDK**, not just the runtime | `dotnet build` |
| PHP | `public static function` | Thread-Safe PHP; namespaced class matching `psr-4` in `composer.json` | none |
| Ruby | `def self.method` | nothing extra | none |

The template in every language already demonstrates the JSON-text convention for collections.
`docs/GRAFTCODE.md` records the verified runtime quirks and Gateway flags.

### Node identity

You do not choose an id. Polymuse derives it from the service and the exposed method:

| Field | Example | Meaning |
|---|---|---|
| service id | `mod:risk` | A project module. External MCP services get `svc_…`; built-ins use `polymuse.native`. |
| remote name | `score` | The MCP tool name. Graftcode uses the bare method name. |
| function id | `mod:risk::score` | What a workflow node stores in `functionId`. |
| display name | `Score` | Humanised from the tool name/title; used in the library. |

Discovery sorts by display name. If a Gateway restarts and its method names change slightly
(for example `calculate_average` → `Analytics.calculate_average`), the registry re-binds a node by
the trailing name before marking it unresolved. A renamed or removed method shows as an unresolved
node; drag a fresh node from the library to replace it.

### Refresh and recovery

- **Saving code** is the usual refresh. The module restarts and rediscovery is automatic.
- **Hover a service → ↻ Refresh functions** forces a new `tools/list` without a restart.
- **Disconnected** means no session; **Failed** shows the Gateway error in the Services view.
- **Gateway output** in the bottom panel has the build and startup log. First Gateway start can
  take 30–60 seconds while the runtime is extracted; later starts are faster.

## 2. Add a node in the browser / repository workspace

The repository's demo modules are ordinary files. This path is useful when running `pnpm dev`
instead of the desktop app.

1. Edit `services/python-analytics/analytics.py` or
   `services/typescript-transforms/src/transformations.ts`.
2. Restart that Gateway:

   ```bash
   ./scripts/start-services.sh      # Windows: scripts/start-services.ps1
   # or, for one module:
   gg ./services/python-analytics/analytics.py --runtime python --port 8001 --httpPort 8101
   ```

   Rebuild TypeScript before starting it when its source changed:

   ```bash
   pnpm --filter polymuse-transformations build
   ```

3. In Polymuse, hover the service in **Connections / Services** and choose **↻ Refresh**.
4. The new method appears in the function library. Add it to a graph and run it.

There is no per-function registration anywhere in the editor. The only contract is
`tools/list` and `tools/call`.

## 3. Turn any MCP server into nodes

You are not limited to modules that Polymuse manages. If a service already speaks MCP, connect it
directly:

1. Choose **Connect MCP service** in the Services panel (or `Connect MCP service…` in the command
   palette).
2. Enter a name, the MCP endpoint (Graftcode uses `/mcp`), a runtime label, and optionally an
   auth header.
3. Choose a route:
   - **Via execution host** (default) — the local host opens the session and bridges it over
     WebSocket. Works when the server does not enable browser CORS.
   - **Direct from the editor** — the browser/Electron renderer connects itself. The server must
     allow CORS.
4. **Connect & discover.** Polymuse lists tools and creates one node per tool.

Details:

- Transport is tried as **Streamable HTTP**, then legacy **SSE**.
- Parameter schemas become ports. Unsupported/opaque schemas become `unknown` rather than a guess.
- A single-key `{ value: T }` or `{ result: T }` output wrapper is unwrapped.
- A tool excluded by a service allowlist, or one whose normalisation throws, is skipped; the service
  still connects but is marked **Degraded** with the skipped count.
- MCP carries scalars only in Graftcode 1.5. For such parameters Polymuse JSON-encodes arrays and
  objects and JSON-decodes collection results. Other MCP servers with full JSON schemas keep
  native arrays/objects.
- An auth header is stored in the local credential store; exports only keep the opaque credential
  reference.
- Descriptions are treated as untrusted metadata and truncated; they are displayed as text.

This route needs **no Graftcode and no generated Graft**. Any MCP-capable server works, including
Gateways on another machine.

## 4. Write or generate workflows as files

A workflow is a validated JSON document. The desktop IDE saves it as
`workflows/<name>.polymuse.json`; the browser can export/import the same shape. Editing it by hand
is supported and is the easiest way to generate graphs from a script.

A minimal two-node graph:

```json
{
  "schemaVersion": 1,
  "id": "wf_risk",
  "name": "risk-check",
  "services": [
    {
      "id": "svc-risk",
      "name": "Risk",
      "language": "python",
      "integration": "mcp",
      "endpoint": "http://localhost:8101/mcp",
      "enabled": true,
      "createdAt": "2026-12-05T09:00:00.000Z",
      "updatedAt": "2026-12-05T09:00:00.000Z"
    }
  ],
  "nodes": [
    {
      "id": "amount",
      "functionId": "polymuse.native::number_input",
      "label": "Amount",
      "position": { "x": 0, "y": 0 },
      "parameters": { "value": 250 },
      "config": {}
    },
    {
      "id": "score",
      "functionId": "svc-risk::score",
      "position": { "x": 320, "y": 0 },
      "parameters": { "limit": 100 },
      "config": {}
    },
    {
      "id": "out",
      "functionId": "polymuse.native::visual_output",
      "position": { "x": 680, "y": 0 },
      "parameters": {},
      "config": {}
    }
  ],
  "edges": [
    {
      "id": "e1",
      "sourceNodeId": "amount",
      "sourceOutput": "result",
      "targetNodeId": "score",
      "targetParameter": "value"
    },
    {
      "id": "e2",
      "sourceNodeId": "score",
      "sourceOutput": "result",
      "targetNodeId": "out",
      "targetParameter": "value"
    }
  ],
  "viewport": { "x": 0, "y": 0, "zoom": 1 },
  "createdAt": "2026-12-05T09:00:00.000Z",
  "updatedAt": "2026-12-05T09:00:00.000Z"
}
```

Rules that matter when hand-writing a document:

- `functionId` is `serviceId::remoteName`. Native nodes use `polymuse.native::<name>`.
- Every node has exactly one output port, `result`.
- An edge names a `sourceNodeId`, a `targetNodeId` and a `targetParameter`.
- `parameters` are literals used only when the target parameter has no incoming edge.
  Resolution order is **connected > literal > default**.
- `services` must include every non-native service a node references. Desktop module services use
  ids `mod:<module>` and their live endpoint is filled in by the app.
- `schemaVersion` is `1`. Import and file open validate the full document before it reaches the
  canvas.
- `app` is optional: it selects which input/output nodes appear in **App** view and whether the
  workflow auto-runs.

Run it headlessly with the same engine:

```bash
pnpm run-workflow workflows/risk-check.polymuse.json
# Override a service endpoint without editing the file:
pnpm run-workflow workflows/risk-check.polymuse.json --mcp svc-risk=http://localhost:8101/mcp
```

The CLI connects every MCP service, loads configured Grafts, executes the DAG and prints output
nodes. It exits non-zero when the run is not a success.

## 5. Generated Grafts (optional typed transport)

A Graft is Graftcode's typed caller package. It is not required for node creation: the same
functions are already available over MCP. Use it when you want typed positional invocation over
Hypertube or want to demonstrate the transport mix.

1. Open Vision for the Gateway (`http://localhost:8002/GV`) and copy the exact npm install command.
2. Install that package in `apps/execution-host/`.
3. Copy `apps/execution-host/graft.config.example.json` to `graft.config.json`, then fill in the
   package name, export, `GraftConfig` values and methods **from Vision**.
4. Start the host (`pnpm host`). Its services appear in Polymuse as Graft services.

Graft nodes are called positionally in parameter order. A Graft cannot expose a method that the
configured export does not contain. If anything is wrong with the package, the MCP services still
work; keep the graph runnable over MCP.

## 6. Native nodes (maintainers only)

The built-in input, utility and output blocks are defined in
`packages/integrations/src/local/functions.ts`. Each `NativeSpec` supplies:

- a name (the id suffix), display name and description;
- `role`: `input`, `utility` or `output`;
- typed parameters and an output type;
- an optional `renderer` hint (`json`, `text`, `chart`, `table`, `visual`);
- an implementation run in-process by `LocalInvocationAdapter`.

Adding one is a source change: edit the `SPECS` array, rebuild the app, and the block is available
everywhere. This is how to add a block like **CSV** or **Extract Property**, not how to add business
logic — business logic belongs in a module so it has a language, a Gateway and a real execution
boundary.

## The node contract

Use this checklist before saving a new function:

- It is **public and static** (Python: `@staticmethod`; Ruby: `def self.…`).
- Every parameter is **typed** (Python type hints; TypeScript/Java/C#/PHP signatures).
- It returns a concrete JSON-serialisable value. Collections are returned as **JSON text** when the
  Gateway advertises scalar-only ports.
- Collection parameters are accepted as JSON text and parsed inside the function.
- It avoids process-global state, sleeps and unpredictable side effects; the engine may retry only
  idempotent functions and races calls against a timeout.
- Its name is unique inside the module. MCP tool names are bare method names.
- It does not depend on `Intl` in Node.
- For PHP, the namespace and `composer.json` `psr-4` entry still match.
- For Java, the module is built with `-parameters`; for C#, the SDK is installed.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Module serves **zero tools** | Node module has no `<main>.d.ts` beside `main` | Use the desktop build (it generates one) or write the declaration. |
| Parameters are `arg0`, `arg1` | Java compiled without `-parameters` | Rebuild through Polymuse or add the flag. |
| Parameters arrive `undefined` | Missing Python type hints | Annotate the parameters and save. |
| A list arrives as a string | Graftcode 1.5 MCP is scalar-only | Accept `str` and `json.loads` / `JSON.parse` it. |
| A list result shows `<unsupported value>` | Returned natively | Return `json.dumps(...)` / `JSON.stringify(...)`. |
| `Intl is not defined` | Node module used `Intl` | Format numbers manually. |
| PHP: `Class not found` | Namespace and `psr-4` disagree | Align the class namespace and composer autoload. |
| PHP: `php8ts.dll` error | Non-Thread-Safe PHP | Install the ZTS build. |
| `.NET` build fails | Runtime-only `dotnet` first on PATH | Install the SDK; Polymuse finds the SDK. |
| Function missing after edit | Gateway failed to rebuild | Read **Gateway output**; fix the build error and save again. |
| Node is unresolved after a rename | Old function id no longer exists | Re-bind by name normally works; otherwise drag a fresh node. |
| Service is red after ~8 s | Gateway stopped or crashed | Restart the module; health checks reconnect automatically. |

## Related docs

- `docs/GRAFTCODE.md` — verified `gg` behaviour per runtime, wire convention and transport roles.
- `docs/ARCHITECTURE.md` — discovery, registry, adapters and execution.
- `docs/PRD.md` — implementation status.
- `README.md` — setup, desktop IDE and commands.
