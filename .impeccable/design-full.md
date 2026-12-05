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

## Overview

**Creative North Star: "The Category Standard, Played Straight"**

Polymuse looks like the tool its users already live in. The frame is VS Code Dark Modern: neutral greys in two layers, a 48px activity bar, uppercase view titles, 35px tab strips, a 22px status bar. The workflow canvas sits inside it as one more editor tab and speaks n8n's grammar: dotted ground, bordered node cards, coloured type ports, and edges that change state as a run moves through them. Nothing is invented to look different. Distinction comes from precision, density and correct state.

The surface is dense and quiet. Body text is 13px and most controls are 22 to 26px tall. Text carries hierarchy through grey steps (bright, text, muted, faint) far more than through size. Colour is rationed: one blue accent marks the thing you have selected, the thing that has focus, and the Run action. State colours (green, amber, red) report outcomes. Language colours appear only as 8px identity dots. Everything else is grey.

The world refuses quirk and ornament: no gradients, no glow, no tinted chrome, no display typography outside the single Welcome wordmark.

**Key Characteristics:**
- Two neutral layers: obsidian editor ground (#1f1f1f) and panel chrome (#181818). Both are neutral, not cool.
- One blue accent, rationed to selection, focus, the primary Run action and that action's in-flight progress.
- State is shape plus colour plus label: lucide check, triangle, cross, spinner, never colour alone.
- System UI sans for all UI text; mono only for identifiers, values, types, code and timestamps.
- 1px borders, 4px and 6px radii, soft shadows only on things that float.
- IDE density: 13px base, 22px rows, 26px controls.

## Colors

A neutral dark-grey frame with one blue accent and a small, disciplined set of semantic and identity hues borrowed from the Dark Modern and Dark+ palettes.

### Primary
- **Dark Modern Blue** (accent): the fill of the primary Run button, the 1px top rule on the active editor tab, the border of a selected node, the minimap mark of a selected node, the focus outline and focused-input border, and the resize sash on hover. Darkens to **Pressed Blue** (accent-hover) on hover.
- **Signal Blue Text** (accent-text): the accent as text, stroke or icon on dark ground, where the fill blue fails AA. Used for the active bottom-panel tab underline, selected edges, the connection line, and the running state: the busy spinner glyph, the node's indeterminate progress line, and the dashed flowing edge.

### Secondary (state)
- **Run Green** (success): succeeded node glyph, successful run in the status bar, success lines in the run trace, success toast border.
- **Blocked Amber** (warn): blocked or degraded state, warnings count, host offline, blocked-node error strip.
- **Failure Red** (error): failed glyphs, failed-service badge on the activity bar, unresolved node dashed border, error strips, error toast, failed node in the minimap.

Settled edges use darkened versions of the state hues so the canvas stays readable after a run: a dim green stroke (#2f7d3e) for succeeded edges and a dim amber dashed stroke (#7a5a1c) for edges into a blocked node.

### Tertiary (identity and data)
- **Language identity dots** (python, typescript, javascript, java, csharp, php, ruby, native): 8px round marks on node headers, library group headers and inspector language rows. Python is a soft gold, TypeScript its brand blue, Java a burnt orange, C# a plum, Built-in a neutral grey.
- **Port colours**: number and integer ports teal (port-number), string ports Run Green, boolean ports Blocked Amber, arrays orchid (port-array), objects tan (port-object), anything else muted grey. All clear 3:1 on both obsidian and panel.
- **Value colours** in the result viewer follow Dark+ syntax: numbers sage (value-number), strings terracotta (value-string), booleans keyword blue (value-boolean), object keys pale blue (value-key).

### Neutral
- **Obsidian** (obsidian): the editor and canvas ground, the active editor tab, the app background.
- **Panel** (panel): title bar, activity bar, side bar, inspector, bottom panel, status bar, inactive tabs, node card bodies, the canvas toolbar.
- **Overlay** (overlay): every floating surface: menus, the command palette, dialogs, toasts, chart tooltips, Monaco widgets.
- **Control** (control): input, select and secondary-button fill. Hovered secondary buttons step up to border-strong (#3c3c3c).
- **Slate** (slate): keycaps, table headers in the output view, parameter pickers.
- **Hover** (hover) and **Selected** (selected): list-row hover and list-row selection, exactly as Dark Modern.
- **Border** (border): 1px dividers between regions and inside node cards. **Border Strong** (border-strong): outlines of controls, nodes, menus, dialogs and the floating canvas chrome.
- **Bright** (bright), **Text** (text), **Muted** (muted), **Faint** (faint): the four text steps. Bright for names, titles and active items; text for body; muted for secondary info and inactive tabs; faint for placeholders, timestamps and inactive activity icons.

### Named Rules
**The Rationed Blue Rule.** The accent marks only selection, focus, the primary Run action and Run's in-flight progress. A link, a brand flourish, a category or a log line is never blue.

**The Neutral Chrome Rule.** Both surface layers are true neutral greys (#181818 chrome, #1f1f1f ground). No cool or blue-black tint anywhere in the frame.

**The Dot-Size Identity Rule.** A language colour is never larger than an 8px dot or a short text tag. It never fills a node, a header, a tab or an edge.

**The Quiet Trace Rule.** Run-trace rows render in text colour. Only error, warn and success messages take their state hue.

## Typography

**Display Font:** none; the UI is single-family.
**Body Font:** Segoe UI Variable Text (with Segoe UI, system-ui, -apple-system, Ubuntu, Noto Sans)
**Label/Mono Font:** JetBrains Mono Variable (with Cascadia Code, Consolas, ui-monospace)

**Character:** The platform's own UI face at IDE density, paired with a technical mono that appears only where the content is machine text. The system face is this world's native material, the same choice VS Code makes. It is not a display face.

### Hierarchy
- **Display** (300, 26px): the "Polymuse" wordmark on the Welcome screen only.
- **Title** (400 to 600, 15px): dialog titles (semibold), the inspector's selected-object name, Welcome section headings.
- **Node title** (500, 13.5px): the function name on a canvas node.
- **Body** (400, 13px, 1.4): the default for all UI text, list rows, tabs, buttons, toasts.
- **Body small** (400, 12.5px): filter selects, the command-center field, helper paragraphs, empty-state copy.
- **Meta** (400, 12px): the status bar, toolbar counts, node error strips.
- **Label** (600, 11px, 0.04 to 0.06em, uppercase): side-bar view titles, collapsible section headers, inspector section titles. Bottom-panel tabs use the same treatment at 11.5px, regular weight.
- **Code** (mono 400, 12.5px, 1.6): the run trace, value editors, inspector parameter fields.
- **Code small** (mono 400, 11 to 12px): port names, types, literal previews, durations, remote names on nodes.

### Named Rules
**The Mono Means Machine Rule.** Mono is for identifiers, values, types, code and timestamps only. Human-facing names (function display names, library items, node titles, buttons) are sans.

**The Grey-Step Hierarchy Rule.** Rank text by the four grey steps before reaching for size or weight. Only four sizes above 13px exist in the whole product.

**The View-Title Rule.** Uppercase is reserved for the IDE's own region titles (side-bar views, collapsible sections, inspector sections, panel tabs). It titles a region; it never sits above another heading as an eyebrow.

Numbers that update or align use tabular figures.

## Layout

The layout is the VS Code workbench, fixed and complete at first paint: a 34px draggable title bar with a centred command-center field (min(520px, 40vw)); a 48px activity bar (Explorer, Services, Functions, Workflows); a resizable side bar; a centre editor area with a 35px tab strip in which the workflow canvas tab is always present and pinned first, beside code tabs; a right inspector; a resizable bottom panel (Problems, Output, Run trace, Terminal) with a 35px tab row; a 22px status bar. Regions are separated by 1px borders, never by gaps or cards.

Spacing runs on a 4px step: 4, 6, 8, 10, 12, 16px. Horizontal insets are 12px in panels and node cards, 16px for paragraph copy in side bars. Row heights are fixed: 22px for tree and list rows, status items and compact selects; 24px for library rows and the command-center field; 26px for buttons, inputs and toolbar items; 28px for dialog inputs.

The canvas has a 22px dot grid. Its chrome floats: the toolbar (Run, layout, fit, undo, redo, counts) top-left, zoom controls and minimap bottom.

This is a desktop app; responsive behaviour is resizing. Side, inspector and bottom regions resize by sash and collapse; nothing reflows into a mobile layout.

## Elevation & Depth

The frame is flat. Depth inside the workbench comes from the two tonal layers and 1px borders only. Shadows exist only on things that float above the canvas or the frame, and they are soft, black and offset downward, never coloured.

### Shadow Vocabulary
- **Node lift** (`box-shadow: 0 6px 18px -10px rgba(0,0,0,0.8)`): canvas node cards, a tight contact shadow that separates the card from the dot grid.
- **Canvas chrome** (`box-shadow: 0 4px 14px rgba(0,0,0,0.35)`): the floating canvas toolbar. Zoom controls use `0 2px 8px rgba(0,0,0,0.36)`.
- **Popover** (`box-shadow: 0 8px 24px rgba(0,0,0,0.5)`): menus and toasts.
- **Modal** (`box-shadow: 0 16px 48px rgba(0,0,0,0.55)`): dialogs and the command palette, over a 50% black backdrop.

### Named Rules
**The Float-Only Shadow Rule.** If it is docked in the workbench, it has no shadow. Only canvas nodes, canvas chrome, menus, toasts and modals cast one.

**The No-Glow Rule.** No coloured shadows, glows or gradients. Selection is a border colour change, never a halo.

## Shapes

Small, consistent corners. Controls, buttons, inputs, keycaps and tab-adjacent widgets use a 4px radius. Things that float or contain (node cards, menus, dialogs, the command palette, the canvas toolbar, zoom controls, minimap) use 6px. Dots, badges and count pills are fully round. Docked regions (side bar, panel, tabs, status bar) are square.

Borders are always 1px. A dashed border means unresolved (a node whose function is gone). State strips at the foot of a node take the node's bottom radius. Ports are 9px circles with a 2px slate ring.

## Components

### Buttons
Plain, flat, compact.
- **Shape:** 4px radius, 26px tall.
- **Primary:** accent fill, white 13px text, 10px side padding, a 13px lucide icon at stroke 1.75. Reserved for Run (Ctrl+Enter). One per screen.
- **Hover / Focus:** primary darkens to accent-hover; every button shows the 1px accent focus outline (offset -1px) on keyboard focus.
- **Secondary:** control fill, text colour, hover to border-strong. Stop, New workflow, inspector actions.
- **Icon:** 26px square (22px in panel headers), muted icon, hover adds the hover fill and brightens the icon.

### Chips and Badges
- **Count badge:** round pill, #4d4d4d fill, bright 11px tabular text (Problems tab count).
- **Alert badge:** round 15px error pill with white 10px semibold count, pinned to the Services activity icon when a Gateway has failed.
- **Keycap:** slate fill, border-strong outline, 4px radius, mono 11.5px.

### Cards / Containers (function node)
The signature component. An n8n-grade card in Dark Modern materials.
- **Corner Style:** 6px.
- **Background:** panel, on the obsidian canvas.
- **Border:** border-strong at rest; accent when selected; dashed error when unresolved. Disabled nodes drop to 50% opacity.
- **Shadow Strategy:** node lift (see Elevation).
- **Structure:** a 11.5px muted header (identity dot, language label, Graft or MCP invocation, duration and state glyph at the right); the 13.5px medium sans name with its mono remote name below; a divided port list (mono 12px names, faint 11px types, literal previews or a link icon when wired); a divided result row with a mono preview and the `result` port. Failed and blocked nodes end in a tinted strip (state colour at 10% fill, 40% border) carrying the error.
- **Running:** a 2px indeterminate accent-text line slides along the top edge (1.1s, cubic-bezier(0.22, 1, 0.36, 1)).
- **Internal Padding:** 12px horizontal, 6 to 8px vertical.

### Inputs / Fields
- **Style:** control fill, 1px border-strong, 4px radius, bright text, faint placeholder. 26px in panels, 28px in dialogs, 22px for filter selects. Value editors and parameter fields use mono 12.5px; search and naming fields use sans 13px.
- **Focus:** border turns accent; no ring, no glow.
- **Disabled:** 50% opacity.

### Navigation
- **Activity bar:** 48px square buttons with 22px lucide icons at stroke 1.5. Inactive icons faint, hover text, active bright with a 2px bright bar on the left edge. Explorer uses Files, Services uses Server, Functions uses FunctionSquare, Workflows uses Workflow.
- **Editor tabs:** 35px, inactive on panel with muted text, active on obsidian with bright text and a 1px accent rule on the top edge. Dirty state is a text-colour dot that becomes a close cross on hover. Preview tabs are italic.
- **Panel tabs:** uppercase label type, muted, active bright with a 1px accent-text underline.
- **Status bar:** 22px panel strip, muted 12px, items gain a 10% white hover wash. Left: Gateways count, problems, host state. Right: run outcome with its state glyph and duration, then save state or language.

### Canvas
- **Ground:** obsidian with #2e2e2e dots at a 22px gap.
- **Edges:** 1.5px #6b6b6b at rest, 2.25px accent-text when selected. Flowing into a running node: dashed accent-text, animated (6 4 dash, 0.6s linear). Succeeded: dim green. Into a blocked node: dim amber, dotted.
- **Minimap:** panel ground, 6px radius, border-strong outline; nodes neutral #4a4a4a, accent when selected, error when failed or unresolved.
- **Selection box:** accent at 8% fill with a 60% accent-text border.

### Run trace
A mono log at 12.5px/1.6 on the panel: faint `[HH:MM:SS.mmm]` timestamp, a language tag, then the message in text colour. Only error, warn and success messages take their state hue. Rows tied to a node underline on hover and select that node. Filter selects (level, language, node, run) sit in a 30px toolbar.

### State glyph
Lucide CircleCheck (success), Loader2 spinning (busy, accent-text), AlertTriangle (warn), XCircle (error), Circle (idle, faint), each with an aria-label and title. Used on nodes, Gateways and the status bar.

## Do's and Don'ts

### Do:
- **Do** keep the two neutral layers exact: obsidian (#1f1f1f) for editor and canvas ground, panel (#181818) for all chrome.
- **Do** reserve the accent for selection, focus, the Run button and Run's in-flight progress; use accent-text (#4daafc) whenever the blue is text, stroke or icon.
- **Do** pair every state colour with a lucide shape and an accessible label.
- **Do** keep language colours to 8px dots and short trace tags.
- **Do** set function names, node titles and library items in sans; reserve mono for identifiers, values, types, code and timestamps.
- **Do** use 1px borders, 4px radii on controls and 6px on floating containers.
- **Do** keep `color-scheme: dark` so native controls and scrollbars match.
- **Do** keep the canvas tab present in the tab strip at all times.
- **Do** turn off the flowing-edge and progress-line animations under reduced motion.

### Don't:
- **Don't** tint the chrome cool or blue-black; the shipped chrome is neutral.
- **Don't** use the accent for links, logos, categories, ports, log rows or decoration.
- **Don't** fill a node, header, tab or edge with a language colour.
- **Don't** colour ordinary run-trace rows; only error, warn and success messages are tinted.
- **Don't** put shadows on docked regions, and never use coloured shadows, glows or gradients.
- **Don't** use uppercase small text as an eyebrow above a heading; uppercase is for region titles only.
- **Don't** introduce a display typeface or sizes above 15px outside the Welcome wordmark.
- **Don't** signal state by colour alone.
