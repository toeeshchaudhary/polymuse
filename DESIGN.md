---
name: Polymuse
description: A desktop IDE for polyglot functions; VS Code Dark Modern frame with an n8n-grade workflow canvas.
colors:
  obsidian: "#1f1f1f"
  panel: "#181818"
  slate: "#2b2b2b"
  overlay: "#202020"
  control: "#313131"
  hover: "#2a2d2e"
  selected: "#37373d"
  border: "#2b2b2b"
  border-strong: "#3c3c3c"
  text: "#cccccc"
  bright: "#e7e7e7"
  muted: "#9d9d9d"
  faint: "#8b8b8b"
  accent: "#0078d4"
  accent-hover: "#026ec1"
  accent-text: "#4daafc"
  success: "#3fb950"
  warn: "#d29922"
  error: "#f85149"
  python: "#e5c07b"
  typescript: "#3178c6"
  javascript: "#e5c34b"
  java: "#d07a2c"
  csharp: "#9b4f96"
  php: "#8892bf"
  ruby: "#cc342d"
  native: "#8b8b8b"
  port-number: "#4ec9b0"
  port-array: "#c586c0"
  port-object: "#d7ba7d"
  value-number: "#b5cea8"
  value-string: "#ce9178"
  value-boolean: "#569cd6"
  value-key: "#9cdcfe"
typography:
  display:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, Ubuntu, Noto Sans, sans-serif"
    fontSize: "26px"
    fontWeight: 300
    lineHeight: 1.4
  title:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, Ubuntu, Noto Sans, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.4
  node-title:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, Ubuntu, Noto Sans, sans-serif"
    fontSize: "13.5px"
    fontWeight: 500
    lineHeight: 1.4
  body:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, Ubuntu, Noto Sans, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  body-small:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, Ubuntu, Noto Sans, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.45
  meta:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, Ubuntu, Noto Sans, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, BlinkMacSystemFont, Ubuntu, Noto Sans, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.06em"
  code:
    fontFamily: "JetBrains Mono Variable, Cascadia Code, Consolas, ui-monospace, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.6
  code-small:
    fontFamily: "JetBrains Mono Variable, Cascadia Code, Consolas, ui-monospace, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  sm: "4px"
  md: "6px"
  full: "9999px"
spacing:
  "1": "4px"
  "1.5": "6px"
  "2": "8px"
  "2.5": "10px"
  "3": "12px"
  "4": "16px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "26px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-secondary:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "26px"
  button-secondary-hover:
    backgroundColor: "{colors.border-strong}"
  button-icon:
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    size: "26px"
  button-icon-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.bright}"
  input:
    backgroundColor: "{colors.control}"
    textColor: "{colors.bright}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "26px"
  input-value:
    backgroundColor: "{colors.control}"
    textColor: "{colors.bright}"
    typography: "{typography.code}"
    rounded: "{rounded.sm}"
    padding: "4px 8px"
  select-compact:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text}"
    typography: "{typography.body-small}"
    rounded: "{rounded.sm}"
    padding: "0 6px"
    height: "22px"
  list-row:
    textColor: "{colors.text}"
    typography: "{typography.body}"
    height: "22px"
  list-row-hover:
    backgroundColor: "{colors.hover}"
  list-row-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.bright}"
  editor-tab:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.muted}"
    typography: "{typography.body}"
    height: "35px"
  editor-tab-active:
    backgroundColor: "{colors.obsidian}"
    textColor: "{colors.bright}"
  panel-tab:
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    height: "35px"
  panel-tab-active:
    textColor: "{colors.bright}"
  function-node:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    width: "230px"
  menu:
    backgroundColor: "{colors.overlay}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "4px 0"
  dialog:
    backgroundColor: "{colors.overlay}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    width: "480px"
  status-bar:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.muted}"
    typography: "{typography.meta}"
    height: "22px"
  title-bar:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    height: "34px"
  activity-bar:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.faint}"
    width: "48px"
  badge-count:
    backgroundColor: "#4d4d4d"
    textColor: "{colors.bright}"
    rounded: "{rounded.full}"
    padding: "0 6px"
---

# Design System: Polymuse

<!-- impeccable:design-map -->
Name: Polymuse
Colors: primary: accent #0078d4; secondary: success #3fb950; tertiary: python #e5c07b; neutral: obsidian #1f1f1f; primary: accent-hover #026ec1; primary: accent-text #4daafc; secondary: warn #d29922 (+27 more in the sidecar)
Fonts: Segoe UI Variable Text (display, title, node-title, body, body-small, meta, label); JetBrains Mono Variable (code, code-small)
Spacing: 1 4px, 1.5 6px, 2 8px, 2.5 10px, 3 12px, 4 16px
Radius: sm 4px, md 6px, full 9999px
North Star: "The Category Standard, Played Straight"
Rules:
- The Rationed Blue Rule. The accent marks only selection, focus, the primary Run action and Run's in-flight progress.
- The Neutral Chrome Rule. Both surface layers are true neutral greys (#181818 chrome, #1f1f1f ground).
- The Dot-Size Identity Rule. A language colour is never larger than an 8px dot or a short text tag.
- The Quiet Trace Rule. Run-trace rows render in text colour.
- The Mono Means Machine Rule. Mono is for identifiers, values, types, code and timestamps only.
- The Grey-Step Hierarchy Rule. Rank text by the four grey steps before reaching for size or weight.
- The View-Title Rule. Uppercase is reserved for the IDE's own region titles (side-bar views, collapsible sections, inspector sections, panel tabs).
- The Float-Only Shadow Rule. If it is docked in the workbench, it has no shadow.
- The No-Glow Rule. No coloured shadows, glows or gradients.
Elevation:
- Node lift: 0 6px 18px -10px rgba(0,0,0,0.8)
- Canvas chrome: 0 4px 14px rgba(0,0,0,0.35)
- Popover: 0 8px 24px rgba(0,0,0,0.5)
- Modal: 0 16px 48px rgba(0,0,0,0.55)
Don't:
- Don't tint the chrome cool or blue-black; the shipped chrome is neutral.
- Don't use the accent for links, logos, categories, ports, log rows or decoration.
- Don't fill a node, header, tab or edge with a language colour.
- Don't colour ordinary run-trace rows; only error, warn and success messages are tinted.
- Don't put shadows on docked regions, and never use coloured shadows, glows or gradients.
- Don't use uppercase small text as an eyebrow above a heading; uppercase is for region titles only.
- Don't introduce a display typeface or sizes above 15px outside the Welcome wordmark.
- Don't signal state by colour alone.
Full: .impeccable/design-full.md (read a section when you need its detail)
