import { BuiltPrompt } from "./prompts";
import { anthropicApiKey, groqApiKey, llmProvider } from "./config";

export class LlmError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

/** Shared call options for both providers. */
export interface LlmCallOpts {
  model: string;
  maxTokens: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

interface AnthropicResponse {
  content: Array<{ type: string; text?: string }>;
}

interface GroqResponse {
  choices: Array<{ message?: { content?: string } }>;
}

/**
 * Dispatch to the active provider (LENGUA_LLM_PROVIDER). The four LLM
 * functions call this, never a provider directly.
 */
export async function callLlm(prompt: BuiltPrompt, opts: LlmCallOpts): Promise<string> {
  return llmProvider() === "groq" ? callGroq(prompt, opts) : callAnthropic(prompt, opts);
}

/**
 * Minimal Anthropic Messages API client (no SDK dependency).
 * Key comes from ANTHROPIC_API_KEY env only.
 */
export async function callAnthropic(prompt: BuiltPrompt, opts: LlmCallOpts): Promise<string> {
  const key = anthropicApiKey();
  if (!key) throw new LlmError("ANTHROPIC_API_KEY is not set");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort);

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: opts.model,
        max_tokens: opts.maxTokens,
        system: prompt.system,
        messages: [{ role: "user", content: prompt.user }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new LlmError(`Anthropic API error ${res.status}: ${body.slice(0, 300)}`, res.status);
    }
    const data = (await res.json()) as AnthropicResponse;
    const text = data.content
      .filter((b) => b.type === "text" && b.text)
      .map((b) => b.text as string)
      .join("");
    if (!text) throw new LlmError("Anthropic API returned no text content");
    return text;
  } catch (e) {
    if (e instanceof LlmError) throw e;
    if ((e as Error).name === "AbortError") throw new LlmError("Anthropic request timed out");
    throw new LlmError(`Anthropic request failed: ${(e as Error).message}`);
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Minimal Groq chat-completions client (OpenAI-compatible endpoint, no SDK).
 * Key comes from GROQ_API_KEY env only. Free tier, no card required.
 *
 * response_format json_object is safe here: every lengua prompt says
 * "Respond with JSON only", which is what JSON mode requires.
 */
export async function callGroq(prompt: BuiltPrompt, opts: LlmCallOpts): Promise<string> {
  const key = groqApiKey();
  if (!key) throw new LlmError("GROQ_API_KEY is not set");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort);

  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: opts.model,
        max_completion_tokens: opts.maxTokens,
        // gpt-oss reasons before answering; "low" keeps the trace short so
        // the JSON itself fits inside max_completion_tokens.
        reasoning_effort: "low",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new LlmError(`Groq API error ${res.status}: ${body.slice(0, 300)}`, res.status);
    }
    const data = (await res.json()) as GroqResponse;
    const text = data.choices?.[0]?.message?.content ?? "";
    if (!text) throw new LlmError("Groq API returned no text content");
    return text;
  } catch (e) {
    if (e instanceof LlmError) throw e;
    if ((e as Error).name === "AbortError") throw new LlmError("Groq request timed out");
    throw new LlmError(`Groq request failed: ${(e as Error).message}`);
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
