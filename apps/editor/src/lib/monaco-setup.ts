/**
 * Monaco, loaded from the bundle (no CDN: the desktop app works offline) with Vite
 * workers. Imported lazily the first time a code tab opens.
 */
import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import TsWorker from "monaco-editor/language/typescript/ts.worker?worker";
import { onMonacoReady } from "./contributions";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  }
};

monaco.editor.defineTheme("polymuse-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#1f1f1f",
    "editor.lineHighlightBackground": "#2a2d2e80",
    "editorLineNumber.foreground": "#6e7681",
    "editorLineNumber.activeForeground": "#cccccc",
    "editorGutter.background": "#1f1f1f",
    "editorWidget.background": "#202020",
    "editorWidget.border": "#3c3c3c",
    "editor.selectionBackground": "#264f78",
    "focusBorder": "#0078d4",
    "scrollbarSlider.background": "#79797966",
    "scrollbarSlider.hoverBackground": "#646464b3"
  }
});

// Module code runs on Graftcode Gateway, not in a browser: relax DOM-centric diagnostics.
const ts = monaco.typescript;
for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
  defaults.setCompilerOptions({
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    allowJs: true,
    strict: true,
    noEmit: true,
    lib: ["es2022"]
  });
  defaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false });
}

loader.config({ monaco });

// Apply an installed theme and register installed snippet packs on first load.
onMonacoReady(monaco);

export { monaco };
