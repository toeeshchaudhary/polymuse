import { useEffect, useRef, useState } from "react";
import { desktop } from "../../lib/desktop";
import { openFileTab } from "../../lib/monaco-models";
import { cx } from "../../lib/ui";
import { openPreview } from "../../stores/apps";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";

/** "New full-stack app": writes the React + Express + SQLite starter to apps/<name>/ for hand coding. */
export function NewAppDialog() {
  const open = useUi((s) => s.newAppDialog);
  const setOpen = useUi((s) => s.setNewAppDialog);
  const notify = useRuntime((s) => s.notify);
  const [name, setName] = useState("");
  const [taken, setTaken] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setName("");
      void desktop?.apps.available().then(setTaken);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const slug = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const error = slug && taken.includes(slug) ? `An app called ${slug} already exists` : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || error || busy || !desktop) return;
    setBusy(true);
    try {
      await desktop.apps.create(slug, name.trim());
      setOpen(false);
      await openFileTab(`apps/${slug}/src/App.tsx`);
      openPreview(slug);
    } catch (err) {
      notify((err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="m-auto w-[520px] max-w-[92vw] rounded-md border border-border-strong bg-[#202020] p-0 text-text shadow-[0_16px_48px_rgba(0,0,0,0.55)] backdrop:bg-black/50"
      onClose={() => setOpen(false)}
      aria-labelledby="new-app-title"
    >
      <form onSubmit={(e) => void submit(e)} className="p-5">
        <h2 id="new-app-title" className="text-[15px] font-semibold text-bright">
          New full-stack app
        </h2>
        <p className="mt-1 text-[13px] leading-[1.5] text-muted">
          A web app with a React front end, an Express API and a SQLite database, running on one port with live reload. It starts as a small
          working list you replace with your own pages and routes.
        </p>
        <label className="mt-4 block text-[12.5px] text-text" htmlFor="app-name">
          Name
        </label>
        <input
          id="app-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="habit-tracker"
          className="mt-1 h-[28px] w-full rounded-sm border border-border-strong bg-[#313131] px-2 text-[13px] text-bright outline-none focus:border-accent"
          aria-invalid={!!error}
          aria-describedby="app-name-help"
        />
        <p id="app-name-help" className={cx("mt-1 text-[12px]", error ? "text-error" : "text-muted")}>
          {error ?? (slug ? `Creates apps/${slug}/` : "Lowercase letters, digits and dashes.")}
        </p>
        <dl className="mt-4 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-muted">server/api.ts</dt>
          <dd>API routes, served under /api</dd>
          <dt className="text-muted">server/db.ts</dt>
          <dd>Tables in a SQLite file under data/</dd>
          <dt className="text-muted">src/App.tsx</dt>
          <dd>The page (React + TypeScript)</dd>
        </dl>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="h-[28px] rounded-sm px-3 text-[13px] text-text hover:bg-hover" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button type="submit" disabled={!slug || !!error || busy} className="h-[28px] rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover disabled:opacity-50">
            {busy ? "Creating…" : "Create app"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
