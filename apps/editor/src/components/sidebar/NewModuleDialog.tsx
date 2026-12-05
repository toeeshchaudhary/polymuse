import { useEffect, useRef, useState } from "react";
import { BadgeCheck, CircleAlert } from "lucide-react";
import type { ModuleLanguage } from "@polymuse/ide-protocol";
import { createModule } from "../../lib/project-actions";
import { LANG_COLOR, cx } from "../../lib/ui";
import { selectModules, useProject } from "../../stores/project";
import { useRuntime } from "../../stores/runtime";
import { useUi } from "../../stores/ui";

export function NewModuleDialog() {
  const open = useUi((s) => s.newModuleDialog);
  const setOpen = useUi((s) => s.setNewModuleDialog);
  const languages = useProject((s) => s.languages);
  const modules = useProject(selectModules);
  const notify = useRuntime((s) => s.notify);
  const [name, setName] = useState("");
  const [lang, setLang] = useState<ModuleLanguage>("python");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setName("");
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const slug = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const taken = modules.some((m) => m.name === slug);
  const info = languages.find((l) => l.id === lang);
  const error = !slug ? null : taken ? `A module called ${slug} already exists` : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || taken || busy) return;
    setBusy(true);
    try {
      await createModule(slug, lang);
      setOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="m-auto w-[520px] max-w-[92vw] rounded-md border border-border-strong bg-[#202020] p-0 text-text shadow-[0_16px_48px_rgba(0,0,0,0.55)] backdrop:bg-black/50"
      onClose={() => setOpen(false)}
      aria-labelledby="new-module-title"
    >
      <form onSubmit={(e) => void submit(e)} className="p-5">
        <h2 id="new-module-title" className="text-[15px] font-semibold text-bright">
          New module
        </h2>
        <p className="mt-1 text-[13px] leading-[1.5] text-muted">
          A folder of plain code. Polymuse hosts it on its own Graftcode Gateway, and every public static method becomes a node.
        </p>

        <label className="mt-4 block text-[12.5px] text-text" htmlFor="module-name">
          Name
        </label>
        <input
          id="module-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="risk-engine"
          className="mt-1 h-[28px] w-full rounded-sm border border-border-strong bg-[#313131] px-2 text-[13px] text-bright outline-none focus:border-accent"
          aria-invalid={!!error}
          aria-describedby="module-name-help"
        />
        <p id="module-name-help" className={cx("mt-1 text-[12px]", error ? "text-error" : "text-muted")}>
          {error ?? (slug ? `Creates modules/${slug}/` : "Lowercase letters, digits and dashes.")}
        </p>

        <fieldset className="mt-4">
          <legend className="text-[12.5px] text-text">Language</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {languages.map((l) => (
              <label
                key={l.id}
                className={cx(
                  "flex cursor-pointer items-center gap-2 rounded-sm border px-2.5 py-2 text-[13px]",
                  lang === l.id ? "border-accent bg-accent/10 text-bright" : "border-border-strong hover:bg-hover",
                  !l.available && "opacity-70"
                )}
              >
                <input type="radio" name="lang" value={l.id} checked={lang === l.id} onChange={() => setLang(l.id)} className="sr-only" />
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: LANG_COLOR[l.id] }} aria-hidden />
                <span className="flex-1">{l.label}</span>
                {l.verified ? (
                  <BadgeCheck size={14} strokeWidth={1.75} className="text-success" aria-label="Verified with Graftcode Gateway" />
                ) : null}
                {!l.available && <CircleAlert size={14} strokeWidth={1.75} className="text-warn" aria-label="Toolchain not found" />}
              </label>
            ))}
          </div>
        </fieldset>

        {info && (
          <p className={cx("mt-3 rounded-sm border px-2.5 py-2 text-[12.5px] leading-[1.45]", info.available ? "border-border-strong text-muted" : "border-warn/50 text-warn")}>
            {info.available ? info.detail : `${info.detail} You can still create the module; its Gateway will start once the toolchain is installed.`}
            {!info.verified && " Not yet verified end to end with Graftcode Gateway 1.5."}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="h-[28px] rounded-sm px-3 text-[13px] text-text hover:bg-hover" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!slug || taken || busy}
            className="h-[28px] rounded-sm bg-accent px-3.5 text-[13px] text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create module"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
