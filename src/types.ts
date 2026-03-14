// ── Types for openclaw-memory-hooks ──────────────────────────────────

/**
 * Plugin configuration for memory hooks.
 */
export interface MemoryHooksConfig {
  recall: RecallConfig;
  capture: CaptureConfig;
}

export interface RecallConfig {
  enabled: boolean;
  maxResults: number;
  maxCharsPerResult: number;
  timeoutMs: number;
  minQueryLength: number;
  minScore: number;
  skipPatterns: string[];
}

export interface CaptureConfig {
  enabled: boolean;
  mode: "rules" | "llm" | "hybrid";
  llmModel: string;
  maxPerTurn: number;
  skipSessionPatterns: string[];
}

/**
 * Memory search result from openclaw memory-core.
 */
export interface MemorySearchResult {
  path: string;
  startLine: number;
  endLine: number;
  score: number;
  snippet: string;
  source: "memory" | "sessions";
  citation?: string;
}

/**
 * Memory search manager interface (subset of openclaw's MemorySearchManager).
 */
export interface MemorySearchManager {
  search(
    query: string,
    opts?: { maxResults?: number; minScore?: number; sessionKey?: string },
  ): Promise<MemorySearchResult[]>;
}

/**
 * LLM provider config extracted from openclaw config.
 */
export interface LlmProviderConfig {
  baseUrl: string;
  apiKey: string;
  api: string;
}

/**
 * Capture rule pattern definition.
 */
export interface CapturePattern {
  /** Regex pattern to match */
  match: RegExp;
  /** Whether to match on user text or bot reply */
  source: "user" | "bot";
  /** Extraction strategy */
  extract: "full_sentence" | "correction_pair" | "preceding_user_request";
}
