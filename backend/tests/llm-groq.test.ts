/**
 * Groq LLM provider tests (Task 7): callGroq request shape + response
 * parsing, callLlm dispatch by LENGUA_LLM_PROVIDER, and llmMode transitions.
 * fetch is stubbed; no network, no key needed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callGroq, callLlm, LlmError } from "../src/llm/client";
import { groqApiKey, llmMode, llmProvider } from "../src/llm/config";
import type { BuiltPrompt } from "../src/llm/prompts";

const PROMPT: BuiltPrompt = {
  system: "Respond with JSON only.",
  user: 'Respond with JSON only: { "english": "string" }',
};

const GROQ_OK = {
  choices: [{ message: { content: '{"english": "How are you, my son?"}' } }],
};

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const SAVED_ENV = { ...process.env };

beforeEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.LENGUA_LLM_PROVIDER;
  delete process.env.LENGUA_MOCK_LLM;
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of Object.keys(process.env)) {
    if (!(k in SAVED_ENV)) delete process.env[k];
  }
  Object.assign(process.env, SAVED_ENV);
});

describe("callGroq", () => {
  it("posts OpenAI-compatible chat completions with Bearer auth and returns the message content", async () => {
    process.env.GROQ_API_KEY = "gsk-test";
    const fetchMock = stubFetch(GROQ_OK);
    const text = await callGroq(PROMPT, { model: "openai/gpt-oss-120b", maxTokens: 300, timeoutMs: 5000 });
    expect(text).toBe('{"english": "How are you, my son?"}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer gsk-test");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("openai/gpt-oss-120b");
    expect(body.max_completion_tokens).toBe(300);
    expect(body.reasoning_effort).toBe("low");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual([
      { role: "system", content: PROMPT.system },
      { role: "user", content: PROMPT.user },
    ]);
  });

  it("throws LlmError with the status on a non-ok response", async () => {
    process.env.GROQ_API_KEY = "gsk-test";
    stubFetch({ error: { message: "rate limited" } }, 429);
    await expect(
      callGroq(PROMPT, { model: "openai/gpt-oss-120b", maxTokens: 300, timeoutMs: 5000 }),
    ).rejects.toMatchObject({ name: "LlmError", status: 429 });
  });

  it("throws when no Groq key is set", async () => {
    await expect(
      callGroq(PROMPT, { model: "openai/gpt-oss-120b", maxTokens: 300, timeoutMs: 5000 }),
    ).rejects.toThrow("GROQ_API_KEY is not set");
  });
});

describe("callLlm dispatch", () => {
  it("routes to Groq when LENGUA_LLM_PROVIDER=groq", async () => {
    process.env.LENGUA_LLM_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "gsk-test";
    const fetchMock = stubFetch(GROQ_OK);
    await callLlm(PROMPT, { model: "openai/gpt-oss-120b", maxTokens: 300, timeoutMs: 5000 });
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("api.groq.com");
  });

  it("routes to Anthropic by default", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const fetchMock = stubFetch({ content: [{ type: "text", text: '{"english": "hi"}' }] });
    await callLlm(PROMPT, { model: "claude-haiku-4-5", maxTokens: 300, timeoutMs: 5000 });
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("api.anthropic.com");
  });
});

describe("provider selection", () => {
  it("defaults to anthropic and mock with no keys", () => {
    expect(llmProvider()).toBe("anthropic");
    expect(llmMode()).toBe("mock");
    expect(groqApiKey()).toBeUndefined();
  });

  it("is live on groq when the provider is groq and a Groq key is set", () => {
    process.env.LENGUA_LLM_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "gsk-test";
    expect(llmProvider()).toBe("groq");
    expect(llmMode()).toBe("live");
  });

  it("stays mock on groq when the Groq key is missing (Anthropic key does not count)", () => {
    process.env.LENGUA_LLM_PROVIDER = "groq";
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    expect(llmMode()).toBe("mock");
  });

  it("LENGUA_MOCK_LLM=1 forces mock even with a key", () => {
    process.env.LENGUA_LLM_PROVIDER = "groq";
    process.env.GROQ_API_KEY = "gsk-test";
    process.env.LENGUA_MOCK_LLM = "1";
    expect(llmMode()).toBe("mock");
  });
});
