/**
 * Model configuration (spec §6.2).
 *
 * Model identifiers verified against Anthropic's docs on 2026-09-23:
 *  - live calls  -> "claude-haiku-4-5"  (alias for claude-haiku-4-5-20251001;
 *    the spec's pinned name is still valid, the alias tracks the latest
 *    Haiku 4.5 snapshot)
 *  - review     -> "claude-sonnet-5"    (current Sonnet tier; spec's name was
 *    current and remains current)
 *
 * Override with LENGUA_LIVE_MODEL / LENGUA_REVIEW_MODEL env vars.
 */

export const LIVE_MODEL = process.env.LENGUA_LIVE_MODEL ?? "claude-haiku-4-5";
export const REVIEW_MODEL = process.env.LENGUA_REVIEW_MODEL ?? "claude-sonnet-5";

/**
 * Groq free tier (no card required, verified 2026-11-26): openai/gpt-oss-120b
 * at 30 RPM / 1,000 req/day / 8,000 TPM / 200,000 TPD. Same key also powers
 * the Groq STT provider in the M0 harness (whisper-large-v3-turbo).
 * Llama 3.3 70B left the free tier in Aug 2026 (enterprise-only now), so it
 * is not a default. Override with LENGUA_GROQ_LIVE_MODEL / REVIEW_MODEL.
 */
export const GROQ_LIVE_MODEL = process.env.LENGUA_GROQ_LIVE_MODEL ?? "openai/gpt-oss-120b";
export const GROQ_REVIEW_MODEL = process.env.LENGUA_GROQ_REVIEW_MODEL ?? "openai/gpt-oss-120b";

export const LIVE_MAX_TOKENS = 300; // live calls are short JSON
export const REVIEW_MAX_TOKENS = 800;

/**
 * Groq caps need headroom above the Anthropic ones: gpt-oss spends tokens
 * on a reasoning trace first, and that trace counts toward
 * max_completion_tokens. With the Anthropic cap (300) the openers call
 * returned empty output and Groq 400'd with json_validate_failed.
 */
export const GROQ_LIVE_MAX_TOKENS = Number(process.env.LENGUA_GROQ_LIVE_MAX_TOKENS ?? 1024);
export const GROQ_REVIEW_MAX_TOKENS = Number(process.env.LENGUA_GROQ_REVIEW_MAX_TOKENS ?? 2048);

export const LIVE_TIMEOUT_MS = 20_000;
export const REVIEW_TIMEOUT_MS = 45_000;

/** The Anthropic key lives in the backend env only — never sent to the browser. */
export function anthropicApiKey(): string | undefined {
  return process.env.ANTHROPIC_API_KEY || undefined;
}

/** The Groq key lives in the backend env only — never sent to the browser. */
export function groqApiKey(): string | undefined {
  return process.env.GROQ_API_KEY || undefined;
}

export type LlmProvider = "anthropic" | "groq";

/** Which live provider to use. Default "anthropic" preserves prior behavior. */
export function llmProvider(): LlmProvider {
  return process.env.LENGUA_LLM_PROVIDER === "groq" ? "groq" : "anthropic";
}

/** Model for live-turn calls under the active provider. */
export function liveModel(): string {
  return llmProvider() === "groq" ? GROQ_LIVE_MODEL : LIVE_MODEL;
}

/** Model for the (non-live) review call under the active provider. */
export function reviewModel(): string {
  return llmProvider() === "groq" ? GROQ_REVIEW_MODEL : REVIEW_MODEL;
}

/** Token cap for live-turn calls under the active provider. */
export function liveMaxTokens(): number {
  return llmProvider() === "groq" ? GROQ_LIVE_MAX_TOKENS : LIVE_MAX_TOKENS;
}

/** Token cap for the (non-live) review call under the active provider. */
export function reviewMaxTokens(): number {
  return llmProvider() === "groq" ? GROQ_REVIEW_MAX_TOKENS : REVIEW_MAX_TOKENS;
}

/**
 * "mock" when no key is set for the active provider (or LENGUA_MOCK_LLM=1):
 * the LLM functions return deterministic canned responses so the whole flow
 * is demoable without a key.
 */
export function llmMode(): "live" | "mock" {
  if (process.env.LENGUA_MOCK_LLM === "1") return "mock";
  const key = llmProvider() === "groq" ? groqApiKey() : anthropicApiKey();
  return key ? "live" : "mock";
}
