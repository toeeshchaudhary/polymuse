import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ExternalLink, Loader2, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import {
  MUSE_PROVIDERS,
  MUSE_PROVIDER_GROUP_LABEL,
  type MuseAutonomy,
  type MuseCustomProvider,
  type MuseProviderGroup,
  type MuseTestResult
} from "@polymuse/ide-protocol";
import { desktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { useMuse } from "../../stores/muse";
import { StateGlyph } from "../sidebar/StateGlyph";

const GROUP_ORDER: MuseProviderGroup[] = ["popular", "fast", "open", "local", "custom"];

interface PickerEntry {
  id: string;
  name: string;
  blurb: string;
  baseUrl: string;
  model: string;
  models: string[];
  group: MuseProviderGroup;
  keyless?: boolean;
  keyUrl?: string;
  envVar?: string;
  note?: string;
  /** User-added, so it can be removed. */
  custom?: boolean;
}

const field = "w-full rounded-sm border border-border-strong bg-slate px-2 py-[5px] text-[13px] text-bright placeholder:text-faint focus:border-accent focus:outline-none";
const labelCls = "mb-1 block text-[12px] text-text";
const iconBtn = "flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-sm text-muted hover:bg-hover hover:text-bright";

let customSeq = 0;
function newCustomId() {
  customSeq += 1;
  return `custom:${Date.now().toString(36)}-${customSeq}`;
}

export function MuseSettingsForm({ onDone, canClose }: { onDone: () => void; canClose: boolean }) {
  const settings = useMuse((s) => s.settings);
  const setSettings = useMuse((s) => s.setSettings);
  const [preset, setPreset] = useState(settings?.preset ?? "custom");
  const [baseUrl, setBaseUrl] = useState(settings?.baseUrl ?? "");
  const [model, setModel] = useState(settings?.model ?? "");
  const [key, setKey] = useState("");
  const [autonomy, setAutonomy] = useState<MuseAutonomy>(settings?.autonomy ?? "auto");
  const [maxSteps, setMaxSteps] = useState(String(settings?.maxSteps ?? 150));
  const [budgetK, setBudgetK] = useState(String(Math.round((settings?.turnTokenBudget ?? 6_000_000) / 1000)));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<MuseTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "add">("list");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState({ name: "", baseUrl: "", model: "", key: "", keyless: false });
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [modelStatus, setModelStatus] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [removingKey, setRemovingKey] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setPreset(settings.preset);
    setBaseUrl(settings.baseUrl);
    setModel(settings.model);
    setAutonomy(settings.autonomy);
    setMaxSteps(String(settings.maxSteps));
    setBudgetK(String(Math.round(settings.turnTokenBudget / 1000)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.preset, settings?.baseUrl, settings?.model, settings?.autonomy, settings?.maxSteps, settings?.turnTokenBudget]);

  const customProviders = settings?.customProviders ?? [];

  const entries = useMemo<PickerEntry[]>(() => {
    const builtIn: PickerEntry[] = MUSE_PROVIDERS.map((p) => ({
      id: p.id,
      name: p.name,
      blurb: p.blurb,
      baseUrl: p.baseUrl,
      model: p.defaultModel,
      models: p.models,
      group: p.group,
      keyless: p.keyless,
      keyUrl: p.keyUrl,
      envVar: p.envVar,
      note: p.note
    }));
    const custom: PickerEntry[] = customProviders.map((p) => ({
      id: p.id,
      name: p.name,
      blurb: "Your own endpoint",
      baseUrl: p.baseUrl,
      model: p.model,
      models: [],
      group: "custom",
      keyless: p.keyless,
      custom: true
    }));
    return [...builtIn, ...custom];
  }, [customProviders]);

  const active = entries.find((p) => p.id === preset);
  const keyless = !!active?.keyless;
  const savedKey = !!settings?.savedKeys.includes(preset);
  const ready = !!baseUrl.trim() && !!model.trim();
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((p) => !q || `${p.name} ${p.blurb} ${p.id} ${p.baseUrl}`.toLowerCase().includes(q));
  }, [entries, search]);

  const chooseProvider = (entry: PickerEntry) => {
    setPreset(entry.id);
    setBaseUrl(entry.baseUrl);
    setModel(entry.model);
    setKey("");
    setModelOptions(entry.models);
    setModelStatus(null);
    setResult(null);
    setError(null);
    setSearch("");
    setMode("list");
    setPickerOpen(false);
  };

  const choosePresetById = (id: string) => {
    const entry = entries.find((p) => p.id === id);
    if (entry) chooseProvider(entry);
  };

  const save = async () => {
    if (!desktop) return null;
    setSaving(true);
    setError(null);
    try {
      const steps = Number(maxSteps);
      const budget = Number(budgetK) * 1000;
      const next = await desktop.muse.saveSettings({
        preset,
        baseUrl,
        model,
        autonomy,
        ...(maxSteps.trim() && Number.isFinite(steps) ? { maxSteps: steps } : {}),
        ...(budgetK.trim() && Number.isFinite(budget) ? { turnTokenBudget: budget } : {}),
        ...(key ? { apiKey: key } : {})
      });
      setSettings(next);
      setKey("");
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    if (!(await save()) || !desktop) return;
    setTesting(true);
    setResult(null);
    try {
      setResult(await desktop.muse.test());
    } finally {
      setTesting(false);
    }
  };

  const refreshModels = async () => {
    if (!desktop || !baseUrl.trim()) return;
    setRefreshing(true);
    setModelStatus(null);
    try {
      const list = await desktop.muse.models({ baseUrl, preset, ...(key ? { apiKey: key } : {}) });
      if (list.models.length) {
        setModelOptions(list.models);
        if (!model.trim() && list.models.length === 1) setModel(list.models[0]);
      }
      setModelStatus(list.detail);
    } catch (e) {
      setModelStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
    }
  };

  const addProvider = async () => {
    if (!desktop) return;
    const name = draft.name.trim();
    const url = draft.baseUrl.trim();
    if (!name || !url) {
      setError("A provider needs a name and a base URL.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const provider: MuseCustomProvider = {
        id: newCustomId(),
        name,
        baseUrl: url,
        model: draft.model.trim(),
        ...(draft.keyless ? { keyless: true } : {})
      };
      const next = await desktop.muse.saveSettings({
        customProviders: [...customProviders, provider],
        preset: provider.id,
        baseUrl: provider.baseUrl,
        model: provider.model,
        ...(draft.key ? { apiKey: draft.key } : {})
      });
      setSettings(next);
      setPreset(provider.id);
      setBaseUrl(provider.baseUrl);
      setModel(provider.model);
      setKey("");
      setModelOptions([]);
      setModelStatus(null);
      setResult(null);
      setDraft({ name: "", baseUrl: "", model: "", key: "", keyless: false });
      setMode("list");
      setPickerOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const removeProvider = async (id: string) => {
    if (!desktop) return;
    setSaving(true);
    setError(null);
    try {
      const next = await desktop.muse.saveSettings({ customProviders: customProviders.filter((p) => p.id !== id) });
      setSettings(next);
      if (preset === id) choosePresetById("custom");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const removeSavedKey = async () => {
    if (!desktop) return;
    setRemovingKey(true);
    setError(null);
    try {
      const next = await desktop.muse.saveSettings({ preset, baseUrl, model, apiKey: "" });
      setSettings(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRemovingKey(false);
    }
  };

  const renderGroup = (group: MuseProviderGroup) => {
    const items = filtered.filter((p) => p.group === group);
    if (!items.length) return null;
    return (
      <div key={group} className="pb-1">
        <div className="px-2 pb-1 pt-2 text-[10.5px] uppercase tracking-[0.08em] text-faint">{MUSE_PROVIDER_GROUP_LABEL[group]}</div>
        {items.map((p) => {
          const selected = p.id === preset;
          return (
            <div key={p.id} className={cx("group flex items-center", selected && "bg-selected")}>
              <button
                type="button"
                onClick={() => chooseProvider(p)}
                aria-pressed={selected}
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-[6px] text-left hover:bg-hover"
              >
                <span className="flex w-4 shrink-0 justify-center">
                  {selected ? <Check size={13} strokeWidth={2.4} className="text-accent-text" /> : <span className="h-[13px] w-[13px] rounded-full border border-border-strong" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5">
                    <span className="truncate text-[13px] text-bright">{p.name}</span>
                    {p.keyless && <span className="shrink-0 rounded-sm border border-border px-1 text-[10px] uppercase tracking-wide text-muted">Local</span>}
                    {p.custom && <span className="shrink-0 rounded-sm border border-border px-1 text-[10px] uppercase tracking-wide text-muted">Custom</span>}
                  </span>
                  <span className="block truncate text-[11.5px] leading-[1.35] text-muted">{p.blurb}</span>
                </span>
              </button>
              {p.custom && (
                <button
                  type="button"
                  title={`Remove ${p.name}`}
                  aria-label={`Remove ${p.name}`}
                  disabled={saving}
                  onClick={() => void removeProvider(p.id)}
                  className={cx(iconBtn, "mr-1 opacity-0 group-hover:opacity-100 focus:opacity-100")}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <form
      className="space-y-4 pt-1 text-[13px]"
      onSubmit={(e) => {
        e.preventDefault();
        void save().then((s) => s && s.baseUrl && s.model && onDone());
      }}
    >
      <p className="leading-[1.5] text-muted">
        Muse works with any OpenAI-compatible endpoint. Keys are encrypted on this computer and never leave the app's main process.
      </p>

      <div>
        <span className={labelCls}>Provider</span>
        <div className="relative">
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={pickerOpen}
            onClick={() => {
              setPickerOpen((v) => !v);
              setMode("list");
            }}
            className={cx(
              "flex w-full items-center justify-between gap-2 rounded-sm border px-2 py-[6px] text-left",
              pickerOpen ? "border-accent bg-slate" : "border-border-strong bg-slate hover:bg-hover"
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] text-bright">{active?.name ?? "Choose a provider"}</span>
              <span className="block truncate text-[11.5px] text-muted">{active?.blurb ?? "Select where Muse sends its requests"}</span>
            </span>
            <ChevronDown size={15} className={cx("shrink-0 text-muted transition-transform", pickerOpen && "rotate-180")} />
          </button>

          {pickerOpen && (
            <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-sm border border-border-strong bg-panel shadow-lg">
              {mode === "list" ? (
                <>
                  <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5">
                    <Search size={13} className="shrink-0 text-faint" />
                    <input
                      autoFocus
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const first = filtered[0];
                          if (first) chooseProvider(first);
                        }
                      }}
                      placeholder="Search providers"
                      aria-label="Search providers"
                      className="min-w-0 flex-1 bg-transparent text-[12.5px] text-bright placeholder:text-faint focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setMode("add");
                        setError(null);
                      }}
                      className="flex shrink-0 items-center gap-1 rounded-sm border border-border-strong px-1.5 py-[3px] text-[11.5px] text-text hover:bg-hover hover:text-bright"
                    >
                      <Plus size={12} /> Add
                    </button>
                    <button type="button" onClick={() => setPickerOpen(false)} title="Close" aria-label="Close provider menu" className={iconBtn}>
                      <X size={13} />
                    </button>
                  </div>
                  <div role="listbox" aria-label="Providers" className="max-h-[280px] overflow-y-auto py-1">
                    {GROUP_ORDER.map(renderGroup)}
                    {!filtered.length && <p className="px-3 py-3 text-[12px] text-muted">No provider matches “{search}”.</p>}
                  </div>
                  {active?.keyUrl && (
                    <button
                      type="button"
                      onClick={() => void desktop?.app.openExternal(active.keyUrl!)}
                      className="flex w-full items-center gap-1.5 border-t border-border px-2 py-1.5 text-left text-[11.5px] text-accent-text hover:bg-hover"
                    >
                      <ExternalLink size={12} /> Get a key from {active.name}
                    </button>
                  )}
                </>
              ) : (
                <div
                  className="space-y-2 p-2"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && mode === "add") {
                      e.preventDefault();
                      void addProvider();
                    }
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] text-bright">Add a provider</span>
                    <button type="button" onClick={() => setMode("list")} title="Back" aria-label="Back to providers" className={iconBtn}>
                      <X size={13} />
                    </button>
                  </div>
                  <p className="text-[11.5px] leading-[1.4] text-muted">Any endpoint that speaks OpenAI Chat Completions works.</p>
                  <input
                    autoFocus
                    className={field}
                    placeholder="Name (for example, My vLLM box)"
                    aria-label="Provider name"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                  <input
                    className={cx(field, "font-mono text-[12px]")}
                    placeholder="https://api.example.com/v1"
                    aria-label="Base URL"
                    spellCheck={false}
                    value={draft.baseUrl}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  />
                  <input
                    className={cx(field, "font-mono text-[12px]")}
                    placeholder="Default model (optional)"
                    aria-label="Default model"
                    spellCheck={false}
                    value={draft.model}
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  />
                  <input
                    className={cx(field, "font-mono text-[12px]")}
                    placeholder="API key (optional)"
                    aria-label="API key"
                    type="password"
                    autoComplete="off"
                    value={draft.key}
                    onChange={(e) => setDraft({ ...draft, key: e.target.value })}
                  />
                  <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-muted">
                    <input type="checkbox" className="accent-[#0078d4]" checked={draft.keyless} onChange={(e) => setDraft({ ...draft, keyless: e.target.checked })} />
                    Local endpoint, no key needed
                  </label>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={saving || !draft.name.trim() || !draft.baseUrl.trim()}
                      onClick={() => void addProvider()}
                      className="rounded-sm bg-accent px-2.5 py-[4px] text-[12px] text-white hover:bg-accent-hover disabled:bg-slate disabled:text-faint"
                    >
                      {saving ? "Adding…" : "Add provider"}
                    </button>
                    <button type="button" onClick={() => setMode("list")} className="rounded-sm px-2.5 py-[4px] text-[12px] text-muted hover:bg-hover hover:text-bright">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        {active?.note && <p className="mt-1 text-[11.5px] leading-[1.4] text-muted">{active.note}</p>}
      </div>

      <div>
        <label className={labelCls} htmlFor="muse-url">
          Base URL
        </label>
        <input id="muse-url" className={cx(field, "font-mono text-[12.5px]")} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" spellCheck={false} />
      </div>

      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <label className="block text-[12px] text-text" htmlFor="muse-model">
            Model
          </label>
          <button
            type="button"
            disabled={!baseUrl.trim() || refreshing}
            onClick={() => void refreshModels()}
            className="flex items-center gap-1 text-[11.5px] text-accent-text hover:underline disabled:text-faint disabled:no-underline"
          >
            {refreshing ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
            {refreshing ? "Checking…" : "Refresh models"}
          </button>
        </div>
        <input
          id="muse-model"
          className={cx(field, "font-mono text-[12.5px]")}
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder="model-name"
          spellCheck={false}
          list="muse-model-options"
          autoComplete="off"
        />
        <datalist id="muse-model-options">
          {[...new Set([...modelOptions, ...(active?.models ?? [])])].map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <p className="mt-1 text-[12px] text-muted">
          {modelStatus ?? "It must support tool (function) calling. Test checks this."}
        </p>
      </div>

      {!keyless && (
        <div>
          <label className={labelCls} htmlFor="muse-key">
            API key
          </label>
          <input
            id="muse-key"
            type="password"
            autoComplete="off"
            className={cx(field, "font-mono text-[12.5px]")}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={savedKey ? (settings?.preset === preset && settings.keyHint ? `Saved key ending in ${settings.keyHint}` : "Saved key — type to replace") : "Paste your key"}
          />
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-muted">
            {settings?.hasKey && settings.preset === preset && !savedKey && <span>Using a key from the environment.</span>}
            {savedKey && (
              <button type="button" disabled={removingKey} onClick={() => void removeSavedKey()} className="text-accent-text hover:underline disabled:text-faint">
                {removingKey ? "Removing…" : "Remove saved key"}
              </button>
            )}
            {active?.keyUrl && (
              <button type="button" onClick={() => void desktop?.app.openExternal(active.keyUrl!)} className="inline-flex items-center gap-1 text-accent-text hover:underline">
                <ExternalLink size={11} /> Create a key
              </button>
            )}
            {active && active.envVar && <span className="font-mono text-[11px]">{active.envVar}</span>}
          </div>
        </div>
      )}
      {keyless && (
        <p className="rounded-sm border border-border px-2 py-1.5 text-[12px] leading-[1.4] text-muted">
          This is a local endpoint, so no API key is needed. Make sure the server is running before testing.
        </p>
      )}

      <fieldset>
        <legend className={labelCls}>Edits</legend>
        {(
          [
            ["auto", "Auto-edit", "Files inside the project change freely; Undo turn reverts them. Deleting and running commands ask first."],
            ["ask", "Ask before edits", "Every file write waits for your Allow."]
          ] as const
        ).map(([id, title, hint]) => (
          <label key={id} className="flex cursor-pointer gap-2 rounded-sm px-1 py-1 hover:bg-hover">
            <input type="radio" name="muse-autonomy" className="mt-[3px] accent-[#0078d4]" checked={autonomy === id} onChange={() => setAutonomy(id)} />
            <span>
              <span className="block text-bright">{title}</span>
              <span className="block text-[12px] leading-[1.45] text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend className={labelCls}>Limits per message</legend>
        <p className="mb-2 text-[12px] leading-[1.45] text-muted">
          When Muse reaches either limit it pauses and asks. Say "continue" to let it carry on.
        </p>
        <div className="flex gap-3">
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-[12px] text-text" htmlFor="muse-steps">
              Steps
            </label>
            <input id="muse-steps" type="number" min={5} max={1000} inputMode="numeric" className={cx(field, "tabular-nums")} value={maxSteps} onChange={(e) => setMaxSteps(e.target.value)} />
          </div>
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-[12px] text-text" htmlFor="muse-budget">
              Tokens (thousands)
            </label>
            <input id="muse-budget" type="number" min={100} max={100000} step={100} inputMode="numeric" className={cx(field, "tabular-nums")} value={budgetK} onChange={(e) => setBudgetK(e.target.value)} />
          </div>
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-[12.5px] text-error">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="flex gap-2 rounded-sm border border-border px-2 py-1.5 text-[12.5px] leading-[1.45]">
          <StateGlyph state={result.ok ? "ok" : "error"} label={result.ok ? "Test passed" : "Test failed"} size={13} />
          <span className="text-text">{result.detail}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!ready || saving} className="rounded-sm bg-accent px-3 py-[5px] text-[13px] text-white hover:bg-accent-hover disabled:bg-slate disabled:text-faint">
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={!ready || testing || saving} onClick={() => void test()} className="rounded-sm border border-border-strong px-3 py-[5px] text-[13px] text-text hover:bg-hover disabled:opacity-40">
          {testing ? "Testing…" : "Save and test"}
        </button>
        {canClose && (
          <button type="button" onClick={onDone} className="rounded-sm px-3 py-[5px] text-[13px] text-muted hover:bg-hover hover:text-bright">
            Close
          </button>
        )}
      </div>
    </form>
  );
}
