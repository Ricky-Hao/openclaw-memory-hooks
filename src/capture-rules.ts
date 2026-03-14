// ── Rule-based memory capture ───────────────────────────────────────

import type { CapturePattern } from "./types.js";

/**
 * Capture patterns that match user messages or bot replies
 * to extract memorable facts.
 */
export const CAPTURE_PATTERNS: CapturePattern[] = [
  // User explicitly asks to remember
  { match: /记住|别忘了|以后|下次/,       source: "user",  extract: "full_sentence" },
  // User states a preference
  { match: /我喜欢|我不喜欢|我讨厌|我爱|我想要/, source: "user",  extract: "full_sentence" },
  // User corrects the bot
  { match: /不是|不对|错了|应该是/,        source: "user",  extract: "correction_pair" },
  // Bot acknowledges remembering
  { match: /记住了|好的.*记|我记下/,       source: "bot",   extract: "preceding_user_request" },
  // User provides personal info
  { match: /我叫|我是|我的.*是|我在/,      source: "user",  extract: "full_sentence" },
  // Scheduling/reminder context
  { match: /每天|每周|定时|提醒我/,        source: "user",  extract: "full_sentence" },
];

/**
 * Extract memorable facts from a conversation turn using rule-based pattern matching.
 *
 * @param userText - The user's message text
 * @param botReply - The bot's reply text
 * @returns Array of extracted memory strings
 */
export function extractByRules(userText: string, botReply: string): string[] {
  const memories: string[] = [];

  for (const pattern of CAPTURE_PATTERNS) {
    const textToMatch = pattern.source === "user" ? userText : botReply;
    if (!pattern.match.test(textToMatch)) continue;

    let extracted: string | null = null;

    switch (pattern.extract) {
      case "full_sentence":
        // Extract the sentence containing the match from user text
        extracted = extractMatchingSentence(userText, pattern.match);
        break;

      case "correction_pair":
        // Extract the correction context
        extracted = extractCorrectionPair(userText);
        break;

      case "preceding_user_request":
        // When bot confirms remembering, capture the user's full message
        extracted = truncateToMaxLength(userText, 200);
        break;
    }

    if (extracted && extracted.length >= 4) {
      memories.push(extracted);
    }
  }

  return memories;
}

/**
 * Extract the sentence that contains the regex match.
 */
function extractMatchingSentence(text: string, pattern: RegExp): string | null {
  // Split by sentence delimiters
  const sentences = text.split(/[。！？!?；;\n]+/).filter((s) => s.trim().length > 0);

  for (const sentence of sentences) {
    if (pattern.test(sentence)) {
      return truncateToMaxLength(sentence.trim(), 200);
    }
  }

  // Fallback: return the full text if short enough
  if (text.length <= 200) return text.trim();
  return null;
}

/**
 * Extract a correction pair from user text.
 * Looks for patterns like "不是X，是Y" or "X不对，应该是Y".
 */
function extractCorrectionPair(text: string): string | null {
  // Try to match "不是...是..." or "...不对...应该是..."
  const correctionMatch = text.match(
    /(?:不是|不对|错了)[^，。！？!?,;；]*[，,]\s*(?:是|应该是)[^。！？!?；]*|不是[^，。]*[，,][^。！？]*/,
  );
  if (correctionMatch) {
    return truncateToMaxLength(correctionMatch[0].trim(), 200);
  }

  // Fallback: the whole text
  return truncateToMaxLength(text, 200);
}

function truncateToMaxLength(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 3) + "...";
}
