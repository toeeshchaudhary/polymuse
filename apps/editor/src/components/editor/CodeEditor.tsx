import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import { ensureModel, loadMonaco, saveFile } from "../../lib/monaco-models";
import { currentMonacoTheme } from "../../lib/contributions";
import { useProject } from "../../stores/project";

/**
 * One Monaco instance reused across code tabs: switching tabs swaps the model and keeps
 * each file's cursor/scroll (view state). Ctrl+S saves; the Gateway restarts on its own.
 */
const viewStates = new Map<string, Monaco.editor.ICodeEditorViewState | null>();

export function CodeEditor({ path }: { path: string }) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const current = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Create the editor once.
  useEffect(() => {
    let disposed = false;
    void loadMonaco().then((monaco) => {
      if (disposed || !host.current) return;
      editor.current = monaco.editor.create(host.current, {
        theme: currentMonacoTheme(),
        automaticLayout: true,
        fontFamily: '"JetBrains Mono Variable", "Cascadia Code", Consolas, monospace',
        fontSize: 13.5,
        lineHeight: 21,
        fontLigatures: false,
        minimap: { enabled: true, renderCharacters: false, maxColumn: 80 },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: "smooth",
        renderLineHighlight: "all",
        bracketPairColorization: { enabled: true },
        guides: { bracketPairs: "active", indentation: true },
        padding: { top: 8 },
        tabSize: 4,
        model: null
      });
      editor.current.addAction({
        id: "polymuse.save",
        label: "Save",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
        run: () => {
          if (current.current) void saveFile(current.current);
        }
      });
      setLoading(false);
    });
    return () => {
      disposed = true;
      if (current.current && editor.current) viewStates.set(current.current, editor.current.saveViewState());
      editor.current?.dispose();
      editor.current = null;
    };
  }, []);

  // Swap models when the tab changes.
  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    setError(null);
    void ensureModel(path)
      .then((model) => {
        const ed = editor.current;
        if (cancelled || !ed) return;
        if (current.current && current.current !== path) viewStates.set(current.current, ed.saveViewState());
        ed.setModel(model);
        model.updateOptions({ tabSize: /\.(ts|js|json|tsx|mjs|cjs)$/.test(path) ? 2 : 4 });
        const vs = viewStates.get(path);
        if (vs) ed.restoreViewState(vs);
        current.current = path;
        ed.focus();
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [path, loading]);

  const module = useProject((s) => s.project?.manifest.modules.find((m) => path.startsWith(m.dir + "/")));
  const gw = useProject((s) => (module ? s.gateways[module.name] : undefined));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[22px] shrink-0 items-center gap-1 px-3 text-[12px] text-muted" aria-label="Breadcrumb">
        {path.split("/").map((seg, i, all) => (
          <span key={i} className="flex items-center gap-1">
            {i > 0 && <span className="text-faint">›</span>}
            <span className={i === all.length - 1 ? "text-text" : undefined}>{seg}</span>
          </span>
        ))}
        {module && gw && (
          <span className="ml-auto text-[12px]">
            Saving restarts the <span className="text-text">{module.name}</span> Gateway
          </span>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={host} className="absolute inset-0" />
        {(loading || error) && (
          <div className="absolute inset-0 flex items-center justify-center bg-obsidian text-[13px] text-muted">
            {error ? <span className="text-error">{error}</span> : "Loading editor…"}
          </div>
        )}
      </div>
    </div>
  );
}
