// ── Plugin configuration resolution ─────────────────────────────────

import type { MemoryHooksConfig, RecallConfig, CaptureConfig } from "./types.js";

const DEFAULT_RECALL: RecallConfig = {
  enabled: true,
  maxResults: 3,
  maxCharsPerResult: 200,
  timeoutMs: 2000,
  minQueryLength: 5,
  minScore: 0.3,
  skipPatterns: ["看看猫", "看猫", "/reset", "/status", "/new", "/model"],
};

const DEFAULT_CAPTURE: CaptureConfig = {
  enabled: true,
  mode: "hybrid",
  llmModel: "newapi-anthropic/claude-haiku-4-5",
  maxPerTurn: 3,
  skipSessionPatterns: [":cron:", ":subagent:"],
};

/**
 * Resolve the plugin configuration, merging user overrides with defaults.
 */
export function resolvePluginConfig(
  pluginConfig?: Record<string, unknown>,
): MemoryHooksConfig {
  const raw = (pluginConfig ?? {}) as Record<string, unknown>;
  const recallRaw = (raw.recall ?? {}) as Record<string, unknown>;
  const captureRaw = (raw.capture ?? {}) as Record<string, unknown>;

  const recall: RecallConfig = {
    enabled: recallRaw.enabled !== undefined ? Boolean(recallRaw.enabled) : DEFAULT_RECALL.enabled,
    maxResults: typeof recallRaw.maxResults === "number" ? recallRaw.maxResults : DEFAULT_RECALL.maxResults,
    maxCharsPerResult:
      typeof recallRaw.maxCharsPerResult === "number"
        ? recallRaw.maxCharsPerResult
        : DEFAULT_RECALL.maxCharsPerResult,
    timeoutMs: typeof recallRaw.timeoutMs === "number" ? recallRaw.timeoutMs : DEFAULT_RECALL.timeoutMs,
    minQueryLength:
      typeof recallRaw.minQueryLength === "number" ? recallRaw.minQueryLength : DEFAULT_RECALL.minQueryLength,
    minScore: typeof recallRaw.minScore === "number" ? recallRaw.minScore : DEFAULT_RECALL.minScore,
    skipPatterns: Array.isArray(recallRaw.skipPatterns)
      ? (recallRaw.skipPatterns as string[])
      : DEFAULT_RECALL.skipPatterns,
  };

  const capture: CaptureConfig = {
    enabled: captureRaw.enabled !== undefined ? Boolean(captureRaw.enabled) : DEFAULT_CAPTURE.enabled,
    mode: (["rules", "llm", "hybrid"].includes(captureRaw.mode as string)
      ? captureRaw.mode
      : DEFAULT_CAPTURE.mode) as CaptureConfig["mode"],
    llmModel: typeof captureRaw.llmModel === "string" ? captureRaw.llmModel : DEFAULT_CAPTURE.llmModel,
    maxPerTurn: typeof captureRaw.maxPerTurn === "number" ? captureRaw.maxPerTurn : DEFAULT_CAPTURE.maxPerTurn,
    skipSessionPatterns: Array.isArray(captureRaw.skipSessionPatterns)
      ? (captureRaw.skipSessionPatterns as string[])
      : DEFAULT_CAPTURE.skipSessionPatterns,
  };

  return { recall, capture };
}

export { DEFAULT_RECALL, DEFAULT_CAPTURE };
