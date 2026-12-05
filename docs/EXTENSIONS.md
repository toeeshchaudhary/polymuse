# Extensions (Open VSX)

Polymuse installs VS Code packages from [Open VSX](https://open-vsx.org) without an extension host. Declarative contributions (color themes and snippets) activate immediately; executable contributions are installed, inspected and shown in the UI, but only run once an extension host lands.

## What activates today

| Contribution | State | Notes |
| --- | --- | --- |
| `contributes.themes` | Supported | Includes are resolved with cycle detection. Workbench colors feed CSS tokens and token rules define a Monaco theme. |
| `contributes.snippets` | Supported | String/array prefixes, multiline bodies, tab stops and placeholders; language scopes are mapped to Monaco language ids. |
| `contributes.commands`, `languages`, `grammars`, code entry points | Partial | Listed in package details, installed on disk, not executed. |
| Everything else | Inspected | Shown in details; no activation. |

Package details classify each release as **supported**, **partial** or **unsupported** from its manifest. Search results are **unknown** until inspected.

## Theme fidelity

Monaco is not VS Code's TextMate engine. Themes render through:

- **Workbench colors** mapped to a fixed table of Polymuse tokens: `editor.background`, `sideBar.background`, `input.background`, `menu.background`, `list.hoverBackground`, borders, foregrounds, links/buttons, terminal ANSI green/yellow/red for success/warn/error. Unmapped keys are ignored.
- **Token rules** (`tokenColors`) translated to Monaco rules. Only scopes Monaco's tokenizer produces are effective; TextMate-only scopes and semantic token colors have no effect.
- Theme `type`/`uiTheme` selects the Monaco base (`vs-dark`, `vs`, `hc-black`, `hc-light`) and the shell's `color-scheme`.

Preview applies the theme temporarily to the shell, canvas and open Monaco editors. Cancel restores the applied theme. Apply persists the package id and theme id in the extension index.

## Storage

Everything lives under Electron `userData/extensions`:

```
index.json                       active versions, enabled state, active theme
packages/<publisher>.<name>-<version>[-platform]/
staging/                         downloads and extraction, wiped on startup
```

`index.json` is replaced atomically. Per-package mutations are serialized. A previous version is retained for rollback and removed when superseded. Interrupted removals are retried on startup.

## Trust boundary

Only the Electron main process performs network and disk work. Registry responses and redirects must use HTTPS, downloads are bounded, VSIX entries are validated (no absolute paths, traversal, symlinks, duplicates or oversized entries), and the registry SHA-256 digest is checked when supplied. Package icons are fetched in the main process and handed to the renderer as bounded data URLs. README and metadata render as text nodes, never HTML.

## Tests

- `apps/desktop/tests/extensions.test.ts` covers JSONC parsing, ZIP validation, manifest classification, theme/snippet resolution and manager lifecycle (install, enable/disable, update, rollback, restart, uninstall, failed update).
- `bun run --filter @polymuse/desktop typecheck`, `bun run --filter @polymuse/editor typecheck`, `bun run test`.
- UI verification uses Playwright's Electron driver against a temporary `--user-data-dir`; it exercises the live Open VSX API, so it needs network access.
