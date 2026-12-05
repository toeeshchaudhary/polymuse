# Open VSX implementation plan for Polymuse

## What users can do

In the desktop IDE, open **Extensions → Browse**, search Open VSX, inspect an extension’s publisher, version and supported features, then install it. Preview a color theme in the code editor and canvas before applying it. Install a Python snippet pack and use its completions in Sample’s analytics module. Installed themes and snippets work offline after restarting the IDE.

Open VSX provides package discovery and downloads. Polymuse owns installation, activation, persistence and compatibility. Deliver declarative themes and snippets first. Qualify executable plugins against real Sample project tasks before choosing a production extension host.

## 1. Connect the catalog

- Add a registry client under `apps/desktop/src/main/extensions/`. Search via `GET https://open-vsx.org/api/-/search` with encoded query, size and offset. Retrieve package metadata through `GET /api/{namespace}/{name}`. Follow the registry’s version metadata and download links. Pin the selected version and platform for the duration of an install.
- Extend [the desktop API](packages/ide-protocol/src/index.ts) and [the preload bridge](apps/desktop/src/preload/index.ts) with typed search, details, listInstalled, install, installVsix, update, rollback, setEnabled and uninstall operations. Send progress events for downloads and installs. Electron main validates IPC arguments, resolves paths and owns disk and network access.
- Add Browse and Installed tabs alongside the existing desktop sidebar views. Debounce searches, paginate results, ignore stale responses and handle empty results, network errors and rate limits. Keep Installed usable offline. Display package details as untrusted content.
- Prefer stable universal releases for declarative contributions. Inspect the manifest to identify supported contributions, dependencies and executable entry points. Distinguish uninspected packages from supported, partially supported and unsupported packages. Show exactly which features will activate.

**Acceptance.** Search anonymously, select a particular release and see its install status. A slow response from a previous query cannot replace current results. [Open VSX registry API](https://github.com/eclipse-openvsx/openvsx/wiki/Registry-API)

## 2. Build the installer and local index

1. Stage downloads under Electron userData. Bound download time, compressed size, extracted size and entry count. Validate HTTPS destinations through redirects and check the registry digest when supplied. Allow a local VSIX through the native file picker and record its origin.
2. Inspect the archive and parse extension/package.json. Validate identity, release, contribution paths and required dependencies. Reject absolute paths, directory traversal, symlinks and conflicting entries. Resolve referenced themes and snippet files within the staged package.
3. Install into a versioned directory under userData/extensions. Persist ID, source, digest, platform, version, enabled state and previous version in an atomically replaced index. Serialize index mutations and conflicting operations per extension. Validate contributions before switching the active version.
4. Recover abandoned staging directories on startup. Preserve the previous working version if an update fails. On disable, update or uninstall, dispose the old registrations. If removing the active theme, restore Polymuse Dark. Retry interrupted file cleanup on startup.

**Acceptance.** Cover concurrent installs, interruption mid-download, bad checksum, malformed manifest, offline startup, failed update and rollback. An interrupted update leaves the old release usable.

## 3. Activate themes and snippets

**Themes.** Read contributes.themes, parse JSON with comments, and resolve package-local theme includes with cycle detection. Merge inherited colors before overrides. Map editor colors and supported token rules into Monaco and workbench colors into Polymuse shell and canvas CSS variables. Centralize theme selection across [Monaco setup](apps/editor/src/lib/monaco-setup.ts), [code tabs](apps/editor/src/components/editor/CodeEditor.tsx) and [Muse diffs](apps/editor/src/components/muse/MuseReview.tsx). Preview temporarily, restore on cancel, and persist package and theme IDs on Apply. Document rendering limits for TextMate scopes and semantic tokens against tested themes.

**Snippets.** Read contributes.snippets and its referenced files. Support language scopes, global snippets, string or array prefixes, multiline bodies and tab stops. Register disposable Monaco completion providers with snippet insertion enabled. Load enabled contributions on first Monaco initialization and refresh existing editors when activation changes.

**Acceptance.** Preview and cancel a theme, apply it, open a diff, restart offline and disable the theme. Expand a Python snippet in Sample, move through its placeholders, disable the pack and confirm its completions disappear.

## 4. Verify the packaged release

Use deterministic registry responses and small VSIX fixtures for automated tests. Include theme-only, snippet-only, mixed and executable-only manifests. Exercise local file installation and a real Open VSX download in the release smoke check.

Extend the [desktop smoke scenario](apps/desktop/scripts/smoke.mjs) on packaged Linux and Windows. Install a theme and a snippet, restart, update, roll back and uninstall. Save a Sample module with an inserted snippet, wait for its Gateway to restart and run the workflow. Verify the standalone browser editor still starts without desktop IPC.

## 5. Qualify executable extension compatibility

Prototype CodinGame’s Monaco VS Code API integration in the code pane. Select real Open VSX releases, record IDs and versions, inspect their licenses, engine ranges and dependencies, and pin compatible editor and worker packages.

- Test a web command extension in a worker. Bridge document URIs, edits, commands and saves into existing Polymuse editor models. Verify dirty state, undo, save and Gateway rediscovery.
- Test a Python extension that produces diagnostics and go-to-definition in Sample. If it needs Node, use a dedicated desktop extension-host process with workspace trust before activation. Include language-server startup, logs, shutdown and crash recovery.
- Record working features and missing APIs per extension. Measure startup time, bundle size and offline behavior against the existing editor. If target extensions rely heavily on terminals, debuggers or custom views, evaluate Eclipse Theia before expanding the custom integration.

**Decision.** Select a production host based on the tested extensions and the cost of maintaining their required APIs. Keep registry and installed-package state reusable across that decision. [Monaco VS Code API](https://github.com/CodinGame/monaco-vscode-api/wiki/) · [VS Code extension hosts](https://code.visualstudio.com/api/advanced-topics/extension-host) · [Theia compatibility](https://theia-ide.org/docs/user_install_vscode_extensions/)
