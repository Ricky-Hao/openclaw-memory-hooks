// ── Recall hook: before_prompt_build ─────────────────────────────────

import type { RecallConfig, MemorySearchResult, MemorySearchManager } from "./types.js";
import { extractUserTextFromPrompt, isSkippableMessage, cleanQueryText } from "./text-utils.js";

// ── Recall results cache (shared with capture hook) ─────────────────
// Stores the last recall results per session so capture can use them
// for deduplication without an extra search call.
const recallCache = new Map<string, MemorySearchResult[]>();

/** Get cached recall results for a session, then clear the entry. */
export function popRecallCache(sessionKey: string): MemorySearchResult[] {
  const results = recallCache.get(sessionKey) ?? [];
  recallCache.delete(sessionKey);
  return results;
}

/** Max cache entries to prevent memory leaks. */
const MAX_CACHE_SIZE = 100;

/**
 * Type for the search function we'll call.
 */
export type MemorySearchFn = (params: {
  query: string;
  agentId: string;
  config: Record<string, unknown>;
  maxResults: number;
  minScore: number;
}) => Promise<MemorySearchResult[]>;

/**
 * Default search function that uses openclaw's getMemorySearchManager.
 * At runtime the plugin lives inside the openclaw process, so we can
 * resolve the memory search manager via dynamic import of the internal
 * memory module (not the public plugin-sdk barrel).
 */
async function defaultSearchFn(params: {
  query: string;
  agentId: string;
  config: Record<string, unknown>;
  maxResults: number;
  minScore: number;
}): Promise<MemorySearchResult[]> {
  try {
    // The memory search manager factory is an internal export.
    // We try several resolution paths.
    let getMemorySearchManager: ((p: {
      cfg: Record<string, unknown>;
      agentId: string;
      purpose?: string;
    }) => Promise<{ manager: MemorySearchManager | null; error?: string }>) | undefined;

    try {
      // Path 1: Direct internal module (works inside the openclaw process bundle)
      const mod = await import(/* webpackIgnore: true */ "openclaw/plugin-sdk");
      if ("getMemorySearchManager" in mod) {
        getMemorySearchManager = (mod as Record<string, unknown>).getMemorySearchManager as typeof getMemorySearchManager;
      }
    } catch {
      // Not available via plugin-sdk barrel
    }

    if (!getMemorySearchManager) {
      // Path 2: Check globalThis for a memory search accessor
      const globalFn = (globalThis as Record<string, unknown>).__openclaw_getMemorySearchManager;
      if (typeof globalFn === "function") {
        getMemorySearchManager = globalFn as unknown as typeof getMemorySearchManager;
      }
    }

    if (!getMemorySearchManager) return [];

    const { manager, error } = await getMemorySearchManager({
      cfg: params.config,
      agentId: params.agentId,
    });

    if (!manager || error) return [];

    const results = await manager.search(params.query, {
      maxResults: params.maxResults,
      minScore: params.minScore,
    });

    return (results ?? []) as MemorySearchResult[];
  } catch {
    // If import fails or search fails, silently return empty
    return [];
  }
}

/**
 * Handle the before_prompt_build hook.
 *
 * Searches memory for relevant context and returns prependContext
 * to inject into the prompt.
 */
export async function handleRecallHook(params: {
  prompt: string;
  sessionKey?: string;
  agentId?: string;
  config: Record<string, unknown>;
  recallConfig: RecallConfig;
  trigger?: string;
  searchFn?: MemorySearchFn;
}): Promise<{ prependContext?: string } | void> {
  const { prompt, sessionKey, agentId, config, recallConfig, trigger, searchFn } = params;

  if (!recallConfig.enabled) return;
  if (!agentId) return;

  // Skip cron and subagent sessions
  if (trigger === "cron" || trigger === "memory") return;
  if (sessionKey?.includes(":cron:")) return;
  if (sessionKey?.includes(":subagent:")) return;

  // Extract user text from prompt
  const userText = extractUserTextFromPrompt(prompt);
  if (!userText) return;

  // Clean the text for search
  const query = cleanQueryText(userText);
  if (query.length < recallConfig.minQueryLength) return;

  // Check skip patterns
  if (isSkippableMessage(userText, recallConfig.skipPatterns)) return;

  // Search with timeout
  const search = searchFn ?? defaultSearchFn;
  let results: MemorySearchResult[];

  try {
    results = await Promise.race([
      search({
        query,
        agentId,
        config,
        maxResults: recallConfig.maxResults,
        minScore: recallConfig.minScore,
      }),
      new Promise<MemorySearchResult[]>((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), recallConfig.timeoutMs),
      ),
    ]);
  } catch {
    // Timeout or error — silently skip
    return;
  }

  if (!results || results.length === 0) return;

  // Cache results for capture hook dedup
  if (sessionKey) {
    if (recallCache.size >= MAX_CACHE_SIZE) {
      // Evict oldest entry
      const firstKey = recallCache.keys().next().value;
      if (firstKey) recallCache.delete(firstKey);
    }
    recallCache.set(sessionKey, results);
  }

  // Format results into context block
  const context = formatMemoryContext(results, recallConfig.maxCharsPerResult);
  if (!context) return;

  return { prependContext: context };
}

/**
 * Format memory search results into an injection block.
 * Each entry includes the source file and date for LLM context.
 */
export function formatMemoryContext(
  results: MemorySearchResult[],
  maxCharsPerResult: number,
): string {
  if (!results || results.length === 0) return "";

  const lines = results.map((r) => {
    let snippet = r.snippet.trim();
    // Collapse whitespace
    snippet = snippet.replace(/\s+/g, " ");
    // Truncate
    if (snippet.length > maxCharsPerResult) {
      snippet = snippet.slice(0, maxCharsPerResult - 3) + "...";
    }
    // Extract date/time from path and snippet
    // Daily note: "memory/2026-03-12.md" → "2026-03-12", then look for time in snippet header "## 15:07 — auto-captured"
    const dateTag = extractDateFromPath(r.path);
    const timeTag = extractTimeFromSnippet(r.snippet);
    let tag = "";
    if (dateTag && timeTag) {
      tag = ` (${dateTag} ${timeTag})`;
    } else if (dateTag) {
      tag = ` (${dateTag})`;
    } else if (r.path === "MEMORY.md") {
      tag = " (长期)";
    }
    return `• ${snippet}${tag}`;
  });

  return `[Memory — auto-recalled, for reference only]\n${lines.join("\n")}\n[/Memory]`;
}

/**
 * Extract a date string from a memory file path.
 * "memory/2026-03-12.md" → "2026-03-12"
 * "MEMORY.md" → null
 */
function extractDateFromPath(path: string): string | null {
  const match = path.match(/(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

/**
 * Extract time from a snippet that contains a daily note header.
 * "## 15:07:32 — auto-captured\n- 用户下周六回厦门" → "15:07:32"
 * Also supports "## 15:07 —" for backward compat.
 */
function extractTimeFromSnippet(snippet: string): string | null {
  const match = snippet.match(/## (\d{2}:\d{2}(?::\d{2})?)/);
  return match ? match[1] : null;
}
