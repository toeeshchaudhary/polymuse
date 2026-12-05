/**
 * The providers Muse can talk to. Everything here speaks (at least) the OpenAI
 * Chat Completions protocol, which is what `muse/model.ts` implements, so adding a
 * provider is a data change, not a code change.
 *
 * A provider's `models` list is a convenience for the picker; the authoritative
 * list always comes from the endpoint's `GET /v1/models` (the "Refresh" button in
 * Muse settings). Users can also add their own provider in the UI; those are
 * stored in `muse.json` and merged with this catalog.
 */

export type MuseProviderGroup = "popular" | "fast" | "open" | "local" | "custom";

export interface MuseProviderPreset {
  id: string;
  name: string;
  /** One line, shown under the name in the picker. */
  blurb: string;
  /** OpenAI-compatible base URL. `/chat/completions` is appended by the client. */
  baseUrl: string;
  defaultModel: string;
  /** Suggestions for the model field; refreshed from the endpoint on demand. */
  models: string[];
  group: MuseProviderGroup;
  /** Local runtime: no account and no API key. */
  keyless?: boolean;
  /** Where the user creates an API key. */
  keyUrl?: string;
  /** Environment variable Muse also reads when no key is stored. */
  envVar?: string;
  /** The provider lists chat models at `GET /models`, so "Refresh" should work. */
  discoverModels?: boolean;
  /** Shown in the form when the provider has a quirk worth knowing. */
  note?: string;
}

export const MUSE_PROVIDERS: MuseProviderPreset[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    blurb: "One key for hundreds of models from every major lab.",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "deepseek/deepseek-chat",
    models: ["deepseek/deepseek-chat", "anthropic/claude-sonnet-4.5", "openai/gpt-4.1", "google/gemini-2.5-pro", "qwen/qwen3-coder"],
    group: "popular",
    keyUrl: "https://openrouter.ai/keys",
    envVar: "OPENROUTER_API_KEY",
    discoverModels: true
  },
  {
    id: "openai",
    name: "OpenAI",
    blurb: "GPT models straight from the source.",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1",
    models: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "o4-mini", "o3"],
    group: "popular",
    keyUrl: "https://platform.openai.com/api-keys",
    envVar: "OPENAI_API_KEY",
    discoverModels: true
  },
  {
    id: "anthropic",
    name: "Anthropic",
    blurb: "Claude models through Anthropic's OpenAI-compatible endpoint.",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-5",
    models: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"],
    group: "popular",
    keyUrl: "https://console.anthropic.com/settings/keys",
    envVar: "ANTHROPIC_API_KEY",
    note: "Anthropic's compatibility layer supports chat completions and tool calling, but not every OpenAI field."
  },
  {
    id: "google",
    name: "Google Gemini",
    blurb: "Gemini models through Google's OpenAI-compatible API.",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-pro",
    models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    group: "popular",
    keyUrl: "https://aistudio.google.com/app/apikey",
    envVar: "GEMINI_API_KEY",
    discoverModels: true
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    blurb: "Strong coding models at a low price.",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    group: "popular",
    keyUrl: "https://platform.deepseek.com/api_keys",
    envVar: "DEEPSEEK_API_KEY",
    discoverModels: true
  },
  {
    id: "xai",
    name: "xAI",
    blurb: "Grok models with a large context window.",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-4",
    models: ["grok-4", "grok-3", "grok-3-mini", "grok-code-fast-1"],
    group: "popular",
    keyUrl: "https://console.x.ai",
    envVar: "XAI_API_KEY",
    discoverModels: true
  },
  {
    id: "mistral",
    name: "Mistral",
    blurb: "European models, including Codestral for code.",
    baseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-large-latest",
    models: ["mistral-large-latest", "mistral-medium-latest", "codestral-latest", "devstral-medium-latest"],
    group: "popular",
    keyUrl: "https://console.mistral.ai/api-keys",
    envVar: "MISTRAL_API_KEY",
    discoverModels: true
  },
  {
    id: "cerebras",
    name: "Cerebras",
    blurb: "Wafer-scale inference: extremely fast tokens.",
    baseUrl: "https://api.cerebras.ai/v1",
    defaultModel: "gpt-oss-120b",
    models: ["gpt-oss-120b", "llama-3.3-70b", "qwen-3-32b", "llama3.1-8b"],
    group: "fast",
    keyUrl: "https://cloud.cerebras.ai",
    envVar: "CEREBRAS_API_KEY",
    discoverModels: true
  },
  {
    id: "groq",
    name: "Groq",
    blurb: "Low-latency inference for open models.",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    models: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "qwen/qwen3-32b", "moonshotai/kimi-k2-instruct"],
    group: "fast",
    keyUrl: "https://console.groq.com/keys",
    envVar: "GROQ_API_KEY",
    discoverModels: true
  },
  {
    id: "baseten",
    name: "Baseten",
    blurb: "Serverless open models with predictable performance.",
    baseUrl: "https://inference.baseten.co/v1",
    defaultModel: "openai/gpt-oss-120b",
    models: ["openai/gpt-oss-120b", "deepseek-ai/DeepSeek-V3-0324", "moonshotai/Kimi-K2-Instruct", "Qwen/Qwen3-235B-A22B-Instruct-2507"],
    group: "fast",
    keyUrl: "https://app.baseten.co/settings/api_keys",
    envVar: "BASETEN_API_KEY",
    discoverModels: true
  },
  {
    id: "refuseless",
    name: "Refuseless",
    blurb: "Abliterated, uncensored models. Model list is fetched live.",
    baseUrl: "https://api.refuseless.com/v1",
    defaultModel: "qwen3-235b-abliterated",
    models: ["qwen3-235b-abliterated", "llama-3.3-70b-abliterated", "deepseek-r1-abliterated", "kimi-k2-thinking-abliterated"],
    group: "fast",
    keyUrl: "https://refuseless.com",
    envVar: "REFUSELESS_API_KEY",
    discoverModels: true
  },
  {
    id: "together",
    name: "Together AI",
    blurb: "A wide catalog of open models and fine-tunes.",
    baseUrl: "https://api.together.xyz/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    models: ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "Qwen/Qwen3-Coder-480B-A35B-Instruct", "openai/gpt-oss-120b", "moonshotai/Kimi-K2-Instruct"],
    group: "open",
    keyUrl: "https://api.together.ai/settings/api-keys",
    envVar: "TOGETHER_API_KEY",
    discoverModels: true
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    blurb: "Fast hosted open models, good for long agent runs.",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    defaultModel: "accounts/fireworks/models/llama-v3p3-70b-instruct",
    models: ["accounts/fireworks/models/llama-v3p3-70b-instruct", "accounts/fireworks/models/deepseek-v3", "accounts/fireworks/models/qwen3-coder-480b-a35b-instruct"],
    group: "open",
    keyUrl: "https://fireworks.ai/account/api-keys",
    envVar: "FIREWORKS_API_KEY",
    discoverModels: true
  },
  {
    id: "moonshot",
    name: "Moonshot (Kimi)",
    blurb: "Kimi models with long context.",
    baseUrl: "https://api.moonshot.ai/v1",
    defaultModel: "kimi-k2-0711-preview",
    models: ["kimi-k2-0711-preview", "kimi-k2-turbo-preview", "moonshot-v1-32k"],
    group: "open",
    keyUrl: "https://platform.moonshot.ai/console/api-keys",
    envVar: "MOONSHOT_API_KEY",
    discoverModels: true
  },
  {
    id: "zai",
    name: "Z.ai (GLM)",
    blurb: "GLM models, including a free tier.",
    baseUrl: "https://api.z.ai/api/paas/v4",
    defaultModel: "glm-4.6",
    models: ["glm-4.6", "glm-4.5", "glm-4.5-air"],
    group: "open",
    keyUrl: "https://z.ai/manage-apikey/apikey-list",
    envVar: "ZAI_API_KEY",
    discoverModels: true
  },
  {
    id: "qwen",
    name: "Alibaba Qwen",
    blurb: "Qwen and Qwen-Coder through DashScope.",
    baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen3-coder-plus",
    models: ["qwen3-coder-plus", "qwen3-max", "qwen-plus"],
    group: "open",
    keyUrl: "https://bailian.console.alibabacloud.com",
    envVar: "DASHSCOPE_API_KEY",
    discoverModels: true
  },
  {
    id: "nebius",
    name: "Nebius AI Studio",
    blurb: "Open models on Nebius infrastructure.",
    baseUrl: "https://api.studio.nebius.ai/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
    models: ["deepseek-ai/DeepSeek-V3", "Qwen/Qwen3-235B-A22B", "meta-llama/Llama-3.3-70B-Instruct"],
    group: "open",
    keyUrl: "https://studio.nebius.ai",
    envVar: "NEBIUS_API_KEY",
    discoverModels: true
  },
  {
    id: "ollama",
    name: "Ollama",
    blurb: "Local models, free and offline.",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5-coder:7b",
    models: ["qwen2.5-coder:7b", "qwen2.5-coder:14b", "llama3.3", "deepseek-r1:8b"],
    group: "local",
    keyless: true,
    note: "Small local models are weak at multi-step tool use. Good for testing the loop, not for real builds.",
    discoverModels: true
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    blurb: "Local models served from the LM Studio app.",
    baseUrl: "http://localhost:1234/v1",
    defaultModel: "qwen2.5-coder-7b-instruct",
    models: ["qwen2.5-coder-7b-instruct", "llama-3.3-70b-instruct"],
    group: "local",
    keyless: true,
    note: "Start the local server in LM Studio (Developer tab) and load a model first.",
    discoverModels: true
  },
  {
    id: "vllm",
    name: "vLLM / self-hosted",
    blurb: "Your own OpenAI-compatible server.",
    baseUrl: "http://localhost:8000/v1",
    defaultModel: "",
    models: [],
    group: "local",
    keyless: true,
    note: "Works with vLLM, SGLang, LocalAI, llama.cpp's server and anything else that speaks /v1/chat/completions.",
    discoverModels: true
  },
  {
    id: "custom",
    name: "Custom endpoint",
    blurb: "Any other OpenAI-compatible base URL.",
    baseUrl: "",
    defaultModel: "",
    models: [],
    group: "custom"
  }
];

export const MUSE_PROVIDER_GROUP_LABEL: Record<MuseProviderGroup, string> = {
  popular: "Popular",
  fast: "Fast inference",
  open: "More providers",
  local: "Local",
  custom: "Custom"
};

/** Look up a built-in preset by id. */
export function museProvider(id: string): MuseProviderPreset | undefined {
  return MUSE_PROVIDERS.find((p) => p.id === id);
}

/** The env var Muse reads for a provider when no key is stored. */
export function museProviderEnvVar(id: string): string | undefined {
  return museProvider(id)?.envVar;
}
