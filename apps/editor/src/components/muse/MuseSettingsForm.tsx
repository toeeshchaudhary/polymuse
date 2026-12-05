import { useEffect, useState } from "react";
import type { MuseAutonomy, MuseTestResult } from "@polymuse/ide-protocol";
import { desktop } from "../../lib/desktop";
import { cx } from "../../lib/ui";
import { useMuse } from "../../stores/muse";
import { StateGlyph } from "../sidebar/StateGlyph";

const PRESETS: { id: string; label: string; baseUrl: string; model: string; keyless?: boolean }[] = [
  { id: "custom", label: "Custom", baseUrl: "", model: "" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "deepseek/deepseek-chat" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "" },
  { id: "ollama", label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", model: "qwen2.5-coder:7b", keyless: true }
];

const field = "w-full rounded-sm border border-border-strong bg-slate px-2 py-[5px] text-[13px] text-bright placeholder:text-faint focus:border-accent focus:outline-none";
const labelCls = "mb-1 block text-[12px] text-text";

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

  const choosePreset = (id: string) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id);
    if (p && p.id !== "custom") {
      setBaseUrl(p.baseUrl);
      if (p.model) setModel(p.model);
    }
    setResult(null);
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

  const keyless = PRESETS.find((p) => p.id === preset)?.keyless;
  const ready = !!baseUrl.trim() && !!model.trim();

  return (
    <form
      className="space-y-4 pt-1 text-[13px]"
      onSubmit={(e) => {
        e.preventDefault();
        void save().then((s) => s && s.baseUrl && s.model && onDone());
      }}
    >
      <p className="leading-[1.5] text-muted">
        Muse works with any OpenAI-compatible endpoint. The key is encrypted on this computer and never leaves the app's main process.
      </p>

      <div>
        <label className={labelCls} htmlFor="muse-preset">
          Provider
        </label>
        <select id="muse-preset" className={field} value={preset} onChange={(e) => choosePreset(e.target.value)}>
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={labelCls} htmlFor="muse-url">
          Base URL
        </label>
        <input id="muse-url" className={cx(field, "font-mono text-[12.5px]")} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" spellCheck={false} />
      </div>

      <div>
        <label className={labelCls} htmlFor="muse-model">
          Model
        </label>
        <input id="muse-model" className={cx(field, "font-mono text-[12.5px]")} value={model} onChange={(e) => setModel(e.target.value)} placeholder="model-name" spellCheck={false} />
        <p className="mt-1 text-[12px] text-muted">It must support tool (function) calling. Test checks this.</p>
      </div>

      <div>
        <label className={labelCls} htmlFor="muse-key">
          API key {keyless && <span className="text-muted">(not needed for Ollama)</span>}
        </label>
        <input
          id="muse-key"
          type="password"
          autoComplete="off"
          className={cx(field, "font-mono text-[12.5px]")}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={settings?.hasKey ? `Saved key ending in ${settings.keyHint}` : "Paste your key"}
        />
        {settings?.hasKey && (
          <button type="button" className="mt-1 text-[12px] text-accent-text hover:underline" onClick={() => void desktop?.muse.saveSettings({ apiKey: "" }).then(setSettings)}>
            Remove saved key
          </button>
        )}
      </div>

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
