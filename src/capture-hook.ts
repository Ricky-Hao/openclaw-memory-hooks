// ── Capture hook: agent_end ──────────────────────────────────────────

import type { CaptureConfig } from "./types.js";
import {
  extractLatestUserText,
  extractLatestAssistantText,
  isCronOrSubagentSession,
} from "./text-utils.js";
import { extractByRules } from "./capture-rules.js";
import { extractByLlm } from "./capture-llm.js";
import {
  readMemoryFile,
  readTodayDailyNote,
  deduplicateMemories,
  appendToDailyNote,
} from "./memory-io.js";
import { popRecallCache } from "./recall-hook.js";

/**
 * Handle the agent_end hook.
 *
 * Extracts memorable facts from the conversation turn and
 * writes them to the daily note file.
 *
 * This is fire-and-forget — errors are caught and logged silently.
 */
export async function handleCaptureHook(params: {
  messages: unknown[];
  sessionKey?: string;
  workspaceDir?: string;
  captureConfig: CaptureConfig;
  config: Record<string, unknown>;
  success: boolean;
  logger?: { info: (msg: string) => void; error: (msg: string) => void };
}): Promise<void> {
  const { messages, sessionKey, workspaceDir, captureConfig, config, success, logger } = params;

  if (!captureConfig.enabled) return;
  if (!workspaceDir) return;
  if (!success) return;

  // Skip cron/subagent sessions
  if (isCronOrSubagentSession(sessionKey, captureConfig.skipSessionPatterns)) return;

  const userText = extractLatestUserText(messages);
  const botReply = extractLatestAssistantText(messages);
  if (!userText || !botReply) return;

  // Skip very short exchanges (likely just greetings)
  if (userText.length < 4 && botReply.length < 10) return;

  let memories: string[] = [];

  // Get recall cache (related existing memories found during recall hook)
  const recalledMemories = sessionKey ? popRecallCache(sessionKey) : [];
  const existingSnippets = recalledMemories.map((r) => r.snippet.trim());

  // Phase 1: Rule-based extraction (always runs, fast)
  if (captureConfig.mode === "rules" || captureConfig.mode === "hybrid") {
    memories.push(...extractByRules(userText, botReply));
  }

  // Phase 2: LLM extraction (if enabled) — passes existing memories for dedup
  if (captureConfig.mode === "llm" || captureConfig.mode === "hybrid") {
    try {
      const llmMemories = await extractByLlm({
        userText,
        botReply,
        llmModel: captureConfig.llmModel,
        config,
        existingMemories: existingSnippets,
      });
      logger?.info(`[memory-hooks] LLM extracted ${llmMemories.length} memories: ${llmMemories.join("; ").slice(0, 100)}`);
      // In hybrid mode, LLM results take priority — replace rule results
      if (captureConfig.mode === "hybrid" && llmMemories.length > 0) {
        memories = llmMemories;
      } else {
        memories.push(...llmMemories);
      }
    } catch (err) {
      logger?.error(`[memory-hooks] LLM capture error: ${err}`);
    }
  }

  if (memories.length === 0) return;

  // Deduplicate against existing memory
  const existingMemory = await readMemoryFile(workspaceDir);
  const todayNote = await readTodayDailyNote(workspaceDir);
  const existingContent = existingMemory + "\n" + todayNote;

  memories = deduplicateMemories(memories, existingContent);

  // Remove duplicates within the batch
  memories = [...new Set(memories)];

  // Limit per turn
  memories = memories.slice(0, captureConfig.maxPerTurn);

  if (memories.length === 0) return;

  // Write to daily note
  await appendToDailyNote({ workspaceDir, memories });

  logger?.info(
    `[memory-hooks] captured ${memories.length} memories: ${memories.map((m) => m.slice(0, 40)).join("; ")}`,
  );
}
