# Provider selection and addition menu

Branch: `feat/provider-selection`

This change gives Muse a first-class provider picker instead of a four-item preset
dropdown.

## What is new

- **Provider menu** in Muse settings (and the Welcome setup card): searchable list,
  grouped by Popular / Fast inference / More providers / Local / Custom. Each entry
  shows a one-line description and a Local or Custom badge.
- **Add provider** form inside the menu. A custom provider is saved to
  `userData/muse.json` and appears under Custom; it can be removed from the menu.
- **Model discovery**: "Refresh models" calls the endpoint's `GET /models` and fills
  the model suggestions. The model field is still free text, so models that are not
  listed can be typed in.
- **Per-provider API keys**: switching providers no longer loses the previous key.
  Keys are encrypted with Electron `safeStorage` and remain in the main process.
  Old single-key installs are migrated automatically.
- **Environment variables**: when no key is stored, each provider's conventional env
  var is used (`OPENAI_API_KEY`, `CEREBRAS_API_KEY`, `BASETEN_API_KEY`,
  `REFUSELESS_API_KEY`, …). `POLYMUSE_MUSE_KEY` still overrides everything.

## Built-in providers

OpenRouter, OpenAI, Anthropic, Google Gemini, DeepSeek, xAI, Mistral, Cerebras,
Groq, Baseten, Refuseless, Together AI, Fireworks AI, Moonshot (Kimi), Z.ai (GLM),
Alibaba Qwen, Nebius AI Studio, Ollama, LM Studio, vLLM / self-hosted, and Custom.

The catalog lives in `packages/ide-protocol/src/muse-providers.ts`. Adding a provider
is a data change; the client already speaks the OpenAI Chat Completions protocol.

## Files

- `packages/ide-protocol/src/muse-providers.ts` — provider catalog.
- `packages/ide-protocol/src/index.ts` — settings/model types and the `muse:models` channel.
- `apps/desktop/src/main/muse/store.ts` — per-provider encrypted keys and custom providers.
- `apps/desktop/src/main/muse/model.ts` — `listModels()` for `GET /models`.
- `apps/desktop/src/main/index.ts`, `apps/desktop/src/preload/index.ts` — IPC wiring.
- `apps/editor/src/components/muse/MuseSettingsForm.tsx` — provider menu, add form, model refresh.
