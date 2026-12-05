/**
 * Minimal OpenAI-compatible Chat Completions client (streaming), dependency-free.
 * Works with any endpoint that speaks the protocol: OpenRouter, DeepSeek, Groq,
 * Together, Ollama, LM Studio, vLLM, …
 */

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ModelConfig {
  baseUrl: string;
  model: string;
  apiKey?: string;
}

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

export interface StreamResult {
  text: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
  /** Reported by the provider, when it reports it. */
  usage?: Usage;
}

/** Endpoints that rejected `stream_options`; we stop sending it to them. */
const noStreamOptions = new Set<string>();

export class ModelError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

function endpoint(baseUrl: string) {
  return baseUrl.replace(/\/+$/, "") + "/chat/completions";
}

function headers(cfg: ModelConfig): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json", "x-title": "Polymuse" };
  if (cfg.apiKey) h.authorization = `Bearer ${cfg.apiKey}`;
  return h;
}

async function failure(res: Response): Promise<ModelError> {
  let body = "";
  try {
    body = await res.text();
    const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    body = (typeof j.error === "string" ? j.error : j.error?.message) ?? j.message ?? body;
  } catch {
    /* keep raw text */
  }
  const hint =
    res.status === 401 || res.status === 403
      ? " Check the API key in Muse settings."
      : res.status === 404
        ? " Check the base URL (it usually ends in /v1) and the model name."
        : res.status === 429
          ? " The provider is rate-limiting; wait a moment and try again."
          : "";
  return new ModelError(`The model endpoint answered ${res.status}: ${body.slice(0, 400)}${hint}`, res.status);
}

const RETRYABLE = new Set([429, 502, 503, 529]);

/**
 * Rate limits and overloaded providers are routine (Cerebras answers 429 when a busy turn passes its
 * tokens-per-minute limit). Wait as long as the provider asks (Retry-After) or back off, then send
 * the same request again; give up after about two minutes in total, or at once on Stop.
 */
export async function withRetry(send: () => Promise<Response>, signal?: AbortSignal, onWait?: (seconds: number, status: number) => void): Promise<Response> {
  let waited = 0;
  for (let attempt = 0; ; attempt++) {
    const res = await send();
    if (!RETRYABLE.has(res.status) || waited >= 120 || signal?.aborted) return res;
    const asked = Number(res.headers.get("retry-after"));
    const seconds = Math.min(60, Number.isFinite(asked) && asked > 0 ? asked : Math.min(30, 2 ** (attempt + 1)));
    await res.body?.cancel().catch(() => undefined);
    onWait?.(seconds, res.status);
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, seconds * 1000);
      signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
    });
    waited += seconds;
  }
}

/** One non-streaming request. Used by the settings "Test" button. */
export async function complete(cfg: ModelConfig, messages: ChatMessage[], tools: ToolSpec[], signal?: AbortSignal) {
  const res = await fetch(endpoint(cfg.baseUrl), {
    method: "POST",
    headers: headers(cfg),
    body: JSON.stringify({ model: cfg.model, messages, ...(tools.length ? { tools, tool_choice: "auto" } : {}), stream: false }),
    signal
  });
  if (!res.ok) throw await failure(res);
  const j = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[] };
  const m = j.choices?.[0]?.message;
  return { text: m?.content ?? "", toolCalls: m?.tool_calls ?? [] };
}

/**
 * Streams one assistant turn. Calls `onText` for every content delta and returns the full
 * text plus the assembled tool calls (arguments are concatenated across deltas by index).
 */
export async function stream(
  cfg: ModelConfig,
  messages: ChatMessage[],
  tools: ToolSpec[],
  onText: (delta: string) => void,
  signal?: AbortSignal
): Promise<StreamResult> {
  const url = endpoint(cfg.baseUrl);
  const post = (withUsage: boolean) =>
    fetch(url, {
      method: "POST",
      headers: { ...headers(cfg), accept: "text/event-stream" },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        tools,
        tool_choice: "auto",
        stream: true,
        ...(withUsage ? { stream_options: { include_usage: true } } : {})
      }),
      signal
    });
  let res = await withRetry(() => post(!noStreamOptions.has(url)), signal);
  if (res.status === 400 && !noStreamOptions.has(url)) {
    // Some OpenAI-compatible servers reject stream_options. Retry once without it.
    const body = await res.text();
    if (/stream_options|include_usage|unrecognized|unknown|extra/i.test(body)) {
      noStreamOptions.add(url);
      res = await withRetry(() => post(false), signal);
    } else res = new Response(body, { status: 400, statusText: res.statusText, headers: res.headers });
  }
  if (!res.ok) throw await failure(res);
  if (!res.body) throw new ModelError("The model endpoint returned an empty response.");

  // Some endpoints ignore stream:true and answer with plain JSON.
  if (!(res.headers.get("content-type") ?? "").includes("event-stream")) {
    const j = (await res.json()) as { usage?: Usage; choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] }; finish_reason?: string }[] };
    const c = j.choices?.[0];
    const text = c?.message?.content ?? "";
    if (text) onText(text);
    return { text, toolCalls: c?.message?.tool_calls ?? [], finishReason: c?.finish_reason ?? null, usage: j.usage };
  }

  let text = "";
  let finishReason: string | null = null;
  let usage: Usage | undefined;
  const calls: { id: string; name: string; args: string }[] = [];
  const decoder = new TextDecoder();
  let buffer = "";
  const reader = res.body.getReader();

  const handle = (data: string) => {
    if (data === "[DONE]") return;
    let chunk: {
      error?: { message?: string };
      usage?: Usage | null;
      choices?: {
        delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] };
        finish_reason?: string | null;
      }[];
    };
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    if (chunk.error) throw new ModelError(`The model reported an error: ${chunk.error.message ?? "unknown"}`);
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) return;
    const delta = choice.delta;
    if (delta?.content) {
      text += delta.content;
      onText(delta.content);
    }
    for (const tc of delta?.tool_calls ?? []) {
      const i = tc.index ?? calls.length;
      calls[i] ??= { id: "", name: "", args: "" };
      if (tc.id) calls[i].id = tc.id;
      if (tc.function?.name) calls[i].name += tc.function.name;
      if (tc.function?.arguments) calls[i].args += tc.function.arguments;
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line.startsWith("data:")) handle(line.slice(5).trim());
    }
  }
  if (buffer.trim().startsWith("data:")) handle(buffer.trim().slice(5).trim());

  const toolCalls: ToolCall[] = calls
    .filter((c) => c && c.name)
    .map((c, i) => ({ id: c.id || `call_${Date.now()}_${i}`, type: "function", function: { name: c.name, arguments: c.args || "{}" } }));
  return { text, toolCalls, finishReason, usage };
}

/* ---------- Model discovery ---------- */

const NON_CHAT = /(?:^|[-_/:])(embed(?:ding)?|rerank(?:er)?|whisper|tts|moderation|transcrib)/i;

/**
 * Lists the chat models an endpoint advertises at `GET /models`. Directory listings
 * and a few providers return a different shape; we accept the common ones and never
 * throw, so the settings form can show the detail inline.
 */
export async function listModels(baseUrl: string, apiKey?: string): Promise<{ models: string[]; detail: string }> {
  const url = baseUrl.replace(/\/+$/, "") + "/models";
  if (!baseUrl.trim()) return { models: [], detail: "Enter a base URL first." };
  try {
    const res = await fetch(url, { headers: headers({ baseUrl, model: "", apiKey }) });
    if (!res.ok) {
      return { models: [], detail: `The endpoint answered ${res.status}. Check the base URL and key.` };
    }
    const payload = (await res.json()) as unknown;
    const rows = Array.isArray(payload)
      ? payload
      : Array.isArray((payload as { data?: unknown }).data)
        ? ((payload as { data: unknown[] }).data)
        : Array.isArray((payload as { models?: unknown }).models)
          ? ((payload as { models: unknown[] }).models)
          : [];
    const models = [
      ...new Set(
        rows
          .map((row) => (typeof row === "string" ? row : (row as { id?: unknown; name?: unknown })?.id ?? (row as { name?: unknown })?.name))
          .filter((id): id is string => typeof id === "string" && id.trim().length > 0 && !NON_CHAT.test(id))
          .map((id) => id.trim())
      )
    ].sort((a, b) => a.localeCompare(b));
    return models.length
      ? { models, detail: `Found ${models.length} model${models.length === 1 ? "" : "s"}.` }
      : { models: [], detail: "The endpoint listed no chat models." };
  } catch (e) {
    return { models: [], detail: e instanceof Error ? e.message : String(e) };
  }
}
