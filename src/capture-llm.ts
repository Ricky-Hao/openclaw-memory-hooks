// ── LLM-based memory capture ────────────────────────────────────────

import type { LlmProviderConfig } from "./types.js";

/**
 * Extract memorable facts using a lightweight LLM.
 *
 * @param params - User text, bot reply, and LLM config
 * @returns Array of extracted memory strings
 */
export async function extractByLlm(params: {
  userText: string;
  botReply: string;
  llmModel: string;
  config: Record<string, unknown>;
  existingMemories?: string[];
}): Promise<string[]> {
  const { userText, botReply, llmModel, config, existingMemories } = params;

  const provider = resolveLlmProvider(llmModel, config);
  if (!provider) return [];

  const modelId = llmModel.includes("/") ? llmModel.split("/").slice(1).join("/") : llmModel;

  const existingSection = existingMemories && existingMemories.length > 0
    ? `\nExisting memories (already stored):\n${existingMemories.map((m, i) => `${i + 1}. ${m}`).join("\n")}\n`
    : "";

  const systemPrompt = `You are a memory extraction system. Given a conversation turn${existingMemories?.length ? " and a list of existing memories" : ""}, extract 0-3 NEW facts worth remembering long-term. Output a JSON array of strings. If nothing new worth remembering, output [].

Rules:
- Only extract durable facts (preferences, corrections, personal info, agreements, schedules)
- Skip transient chatter, greetings, jokes with no lasting value
- Each fact should be a single concise sentence in Chinese
- Do NOT include sensitive credentials or private data
- If an existing memory already covers the same fact, SKIP it
- If the conversation contains a MORE DETAILED or CORRECTED version of an existing memory, output the updated version (it will replace the old one)
- Do NOT repeat existing memories as-is`;

  const userPrompt = `${existingSection}User: ${userText}\nBot: ${botReply}\n\nOutput:`;

  try {
    const result = await callLlm({
      provider,
      modelId,
      systemPrompt,
      userPrompt,
      maxTokens: 200,
      temperature: 0,
    });

    return parseJsonArray(result);
  } catch {
    // Silently fail — capture LLM errors should not break anything
    return [];
  }
}

/**
 * Resolve the LLM provider config from the openclaw config.
 *
 * The llmModel format is "provider-alias/model-id",
 * e.g. "newapi-anthropic/claude-haiku-4-5".
 */
export function resolveLlmProvider(
  llmModel: string,
  config: Record<string, unknown>,
): LlmProviderConfig | null {
  const providerAlias = llmModel.includes("/") ? llmModel.split("/")[0] : "";
  if (!providerAlias) return null;

  // Navigate to models.providers.{alias}
  const models = config.models as Record<string, unknown> | undefined;
  if (!models) return null;

  const providers = models.providers as Record<string, unknown> | undefined;
  if (!providers) return null;

  const providerCfg = providers[providerAlias] as Record<string, unknown> | undefined;
  if (!providerCfg) return null;

  const baseUrl = providerCfg.baseUrl as string | undefined;
  const apiKey = providerCfg.apiKey as string | undefined;
  const api = (providerCfg.api as string) || "openai-completions";

  if (!baseUrl || !apiKey) return null;

  return { baseUrl, apiKey, api };
}

/**
 * Call the LLM API directly using fetch.
 * Supports OpenAI-compatible and Anthropic APIs.
 */
async function callLlm(params: {
  provider: LlmProviderConfig;
  modelId: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
}): Promise<string> {
  const { provider, modelId, systemPrompt, userPrompt, maxTokens, temperature } = params;

  if (provider.api === "anthropic-messages") {
    return callAnthropicApi(provider, modelId, systemPrompt, userPrompt, maxTokens, temperature);
  }

  // Default: OpenAI-compatible API
  return callOpenAiApi(provider, modelId, systemPrompt, userPrompt, maxTokens, temperature);
}

async function callOpenAiApi(
  provider: LlmProviderConfig,
  modelId: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  temperature: number,
): Promise<string> {
  const url = `${provider.baseUrl.replace(/\/+$/, "")}/chat/completions`;

  const body = {
    model: modelId,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    max_tokens: maxTokens,
    temperature,
  };

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`LLM API error: ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return data.choices?.[0]?.message?.content ?? "";
}

async function callAnthropicApi(
  provider: LlmProviderConfig,
  modelId: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  temperature: number,
): Promise<string> {
  const url = `${provider.baseUrl.replace(/\/+$/, "")}/v1/messages`;

  const body = {
    model: modelId,
    max_tokens: maxTokens,
    temperature,
    system: systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
  };

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": provider.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Anthropic API error: ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };

  return data.content?.find((c) => c.type === "text")?.text ?? "";
}

/**
 * Parse a JSON array from LLM output, with robust fallback.
 */
export function parseJsonArray(text: string): string[] {
  if (!text) return [];

  // Try to find a JSON array in the text
  const match = text.match(/\[[\s\S]*?\]/);
  if (!match) return [];

  try {
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  } catch {
    return [];
  }
}
