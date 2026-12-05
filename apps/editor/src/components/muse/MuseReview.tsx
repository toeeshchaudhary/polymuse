import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import { FileCode2, X } from "lucide-react";
import type { MuseDiffFile } from "@polymuse/ide-protocol";
import { desktop } from "../../lib/desktop";
import { languageFor, loadMonaco } from "../../lib/monaco-models";
import { cx } from "../../lib/ui";
import { useMuse } from "../../stores/muse";
import { currentMonacoTheme } from "../../lib/contributions";

/** Before/after review of one Muse turn: file list on the left, a Monaco diff on the right. */
export function MuseReview() {
  const turn = useMuse((s) => s.reviewTurn);
  const setTurn = useMuse((s) => s.setReviewTurn);
  const dialog = useRef<HTMLDialogElement>(null);
  const [files, setFiles] = useState<MuseDiffFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState(0);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (turn && !d.open) d.showModal();
    else if (!turn && d.open) d.close();
    if (!turn || !desktop) return;
    setFiles(null);
    setError(null);
    setSel(0);
    desktop.muse
      .diff(turn)
      .then((f) => setFiles(f.filter((x) => x.path !== "polymuse.json" && x.before !== x.after)))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [turn]);

  const file = files?.[sel];

  return (
    <dialog
      ref={dialog}
      className="m-auto h-[86vh] w-[1180px] max-w-[94vw] rounded-md border border-border-strong bg-elevated p-0 text-text shadow-[0_16px_48px_rgba(0,0,0,0.55)] backdrop:bg-black/50"
      onClose={() => setTurn(null)}
      aria-labelledby="muse-review-title"
    >
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2.5">
          <h2 id="muse-review-title" className="flex-1 text-[14px] font-semibold text-bright">
            Review Muse's changes
          </h2>
          <span className="text-[12px] text-muted">Red lines were removed, green lines were added.</span>
          <button className="rounded-sm p-1 text-muted hover:bg-hover hover:text-bright" aria-label="Close review" onClick={() => setTurn(null)}>
            <X size={15} strokeWidth={1.75} />
          </button>
        </header>
        {error ? (
          <p className="p-4 text-[13px] text-error">{error}</p>
        ) : !files ? (
          <p className="p-4 text-[13px] text-muted">Loading…</p>
        ) : files.length === 0 ? (
          <p className="p-4 text-[13px] text-muted">No file content changed in this turn.</p>
        ) : (
          <div className="flex min-h-0 flex-1">
            <ul className="w-[240px] shrink-0 overflow-y-auto border-r border-border py-1.5" aria-label="Changed files">
              {files.map((f, i) => (
                <li key={f.path}>
                  <button
                    className={cx("flex w-full items-center gap-1.5 px-3 py-1 text-left text-[12.5px] hover:bg-hover", i === sel ? "bg-selected text-bright" : "text-text")}
                    onClick={() => setSel(i)}
                    title={f.path}
                  >
                    <FileCode2 size={13} strokeWidth={1.75} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{f.path}</span>
                    <span className={cx("shrink-0 text-[11px]", f.before === null ? "text-success" : f.after === null ? "text-error" : "text-muted")}>
                      {f.before === null ? "new" : f.after === null ? "deleted" : "edited"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-w-0 flex-1">{file && <DiffView key={file.path} file={file} />}</div>
          </div>
        )}
      </div>
    </dialog>
  );
}

function DiffView({ file }: { file: MuseDiffFile }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let editor: Monaco.editor.IStandaloneDiffEditor | undefined;
    const models: Monaco.editor.ITextModel[] = [];
    let disposed = false;
    void loadMonaco().then((monaco) => {
      if (disposed || !host.current) return;
      const lang = languageFor(file.path);
      const original = monaco.editor.createModel(file.before ?? "", lang);
      const modified = monaco.editor.createModel(file.after ?? "", lang);
      models.push(original, modified);
      editor = monaco.editor.createDiffEditor(host.current, {
        theme: currentMonacoTheme(),
        automaticLayout: true,
        readOnly: true,
        originalEditable: false,
        // A new or deleted file has nothing to compare against: show it as one column.
        renderSideBySide: file.before !== null && file.after !== null,
        fontFamily: '"JetBrains Mono Variable", "Cascadia Code", Consolas, monospace',
        fontSize: 13,
        lineHeight: 20,
        minimap: { enabled: false },
        scrollBeyondLastLine: false
      });
      editor.setModel({ original, modified });
    });
    return () => {
      disposed = true;
      editor?.dispose();
      models.forEach((m) => m.dispose());
    };
  }, [file]);
  return <div ref={host} className="h-full w-full" />;
}
