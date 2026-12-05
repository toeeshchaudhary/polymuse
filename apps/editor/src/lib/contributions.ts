/**
 * Installed theme and snippet contributions, applied to Monaco and to the shell CSS.
 * Monaco loads lazily: until it is ready we keep the desired theme and snippet sets,
 * then hydrate on the first editor. Activation changes refresh open editors.
 */
import type * as Monaco from "monaco-editor";
import type { ExtensionSnippetSet, ExtensionTheme } from "@polymuse/ide-protocol";

type MonacoNs = typeof Monaco;

let monaco: MonacoNs | null = null;
let theme: ExtensionTheme | null = null;
let snippetSets: ExtensionSnippetSet[] = [];
let snippetDisposables: Monaco.IDisposable[] = [];
const definedThemes = new Set<string>();

const VS_TO_MONACO: Record<string, string> = {
  javascriptreact: "javascript",
  typescriptreact: "typescript",
  "objective-c": "objective-c",
  "c++": "cpp",
  "c#": "csharp",
  sh: "shell",
  shellscript: "shell",
  bat: "bat",
  dos: "bat",
  plaintext: "plaintext",
  "plain text": "plaintext",
  yml: "yaml",
  dockerfile: "dockerfile",
  "vue-html": "html",
  handlebars: "handlebars"
};

export function monacoLanguageFor(vsLanguage: string): string {
  const id = vsLanguage.trim().toLowerCase();
  if (id === "global" || id === "*") return "*";
  return VS_TO_MONACO[id] ?? id;
}

function themeNameFor(t: ExtensionTheme): string {
  return `pm-ext-${t.id.replace(/[^a-zA-Z0-9_-]+/g, "-")}`;
}

function defineTheme(m: MonacoNs, t: ExtensionTheme) {
  const name = themeNameFor(t);
  if (definedThemes.has(name)) return name;
  const rules = t.tokenColors.flatMap((token) => {
    const scopes = Array.isArray(token.scope) ? token.scope : token.scope ? [token.scope] : [];
    if (!scopes.length) return [];
    return [
      {
        token: scopes.join(","),
        foreground: token.settings.foreground?.replace(/^#/, ""),
        background: token.settings.background?.replace(/^#/, ""),
        fontStyle: token.settings.fontStyle
      }
    ];
  });
  m.editor.defineTheme(name, { base: t.uiTheme, inherit: true, rules, colors: { ...t.colors } });
  definedThemes.add(name);
  return name;
}

export function applyThemeToMonaco(m: MonacoNs, t: ExtensionTheme | null) {
  const name = t ? defineTheme(m, t) : "polymuse-dark";
  m.editor.setTheme(name);
}

/** The Monaco theme name for the current contribution; safe before Monaco has loaded. */
export function currentMonacoTheme(): string {
  if (!theme) return "polymuse-dark";
  if (monaco) return defineTheme(monaco, theme);
  return themeNameFor(theme);
}

/** Called once by monaco-setup after Monaco and its workers are configured. */
export function onMonacoReady(m: MonacoNs) {
  monaco = m;
  applyThemeToMonaco(m, theme);
  registerSnippets();
}

export function setThemeSpec(t: ExtensionTheme | null) {
  theme = t;
  if (monaco) applyThemeToMonaco(monaco, t);
}

export function getThemeSpec(): ExtensionTheme | null {
  return theme;
}

function disposeSnippets() {
  for (const d of snippetDisposables) {
    try {
      d.dispose();
    } catch {
      /* already disposed */
    }
  }
  snippetDisposables = [];
}

function registerSnippets() {
  if (!monaco) return;
  disposeSnippets();
  if (!snippetSets.length) return;
  const m = monaco;

  const allLanguages = new Set<string>(m.languages.getLanguages().map((l) => l.id));
  const byLanguage = new Map<string, ExtensionSnippetSet[]>();
  for (const set of snippetSets) {
    const lang = monacoLanguageFor(set.language);
    const key = lang === "*" ? "*" : lang;
    if (key !== "*" && !allLanguages.has(key)) continue; // Monaco has no such language yet
    const list = byLanguage.get(key) ?? [];
    list.push(set);
    byLanguage.set(key, list);
  }

  const register = (lang: string, sets: ExtensionSnippetSet[]) => {
    const provider = m.languages.registerCompletionItemProvider(lang, {
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn
        };
        const suggestions: Monaco.languages.CompletionItem[] = [];
        for (const set of sets) {
          for (const snippet of set.snippets) {
            suggestions.push({
              label: { label: snippet.prefix[0] ?? snippet.name, description: set.packageName },
              kind: m.languages.CompletionItemKind.Snippet,
              detail: snippet.description ? `${snippet.name} — ${snippet.description}` : snippet.name,
              documentation: snippet.description ? { value: snippet.description } : undefined,
              insertText: snippet.body.join("\n"),
              insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              filterText: snippet.prefix.join(" "),
              sortText: `0${snippet.name}`,
              range
            });
          }
        }
        return { suggestions };
      }
    });
    snippetDisposables.push(provider);
  };

  const globals = byLanguage.get("*") ?? [];
  if (globals.length) {
    for (const id of allLanguages) register(id, globals);
  }
  for (const [lang, sets] of byLanguage) {
    if (lang !== "*") register(lang, sets);
  }
}

/** Replace the active snippet packs and refresh every open editor's completions. */
export function setSnippetSets(sets: ExtensionSnippetSet[]) {
  snippetSets = sets;
  if (monaco) registerSnippets();
}

export function getSnippetSets(): ExtensionSnippetSet[] {
  return snippetSets;
}
