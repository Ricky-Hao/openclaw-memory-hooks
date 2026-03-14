// ── Text extraction & cleanup utilities ─────────────────────────────

/**
 * Extract the latest user text from a prompt string.
 *
 * The prompt string typically contains:
 * 1. Conversation info JSON block: `[Conversation info: { ... }]`
 * 2. Group chat history: `[以下是群聊中最近的N条消息]\n...[/群聊消息]`
 * 3. The actual user message text
 *
 * We strip (1) and (2) and return the remaining text.
 */
export function extractUserTextFromPrompt(prompt: string): string {
  if (!prompt) return "";
  return stripMetadataBlocks(prompt);
}

/**
 * Strip all metadata/context blocks from a raw message string.
 *
 * OpenClaw QQ messages contain:
 * 1. Conversation info: ```json { "message_id": ... } ```
 * 2. Sender info: ```json { "label": ... } ```
 * 3. Chat history: ```json [ { "sender": ..., "body": ... }, ... ] ```
 * 4. Actual user text (after all blocks)
 *
 * We strip everything except the actual user text at the end.
 */
export function stripMetadataBlocks(text: string): string {
  if (!text) return "";

  let result = text;

  // Strip all ```json ... ``` blocks (conversation info, sender, chat history)
  result = result.replace(/```json\s*[\s\S]*?```/g, "");

  // Strip "Conversation info (untrusted metadata):" prefix lines
  result = result.replace(/Conversation info \(untrusted metadata\):\s*/gi, "");

  // Strip "Sender (untrusted metadata):" prefix lines
  result = result.replace(/Sender \(untrusted metadata\):\s*/gi, "");

  // Strip "Chat history since last reply (untrusted, for context only):" prefix
  result = result.replace(/Chat history since last reply[^:]*:\s*/gi, "");

  // Strip [Memory ...] blocks from previous recall injection
  result = result.replace(/\[Memory[^\]]*\][\s\S]*?\[\/Memory\]\s*/g, "");

  // Strip media hints like "[media attached: ...]"
  result = result.replace(/\[media attached:[^\]]*\]/g, "");

  // Strip "To send an image back..." hints
  result = result.replace(/To send an image back[^\n]*/g, "");

  // Collapse whitespace and trim
  result = result.replace(/\n{3,}/g, "\n\n").trim();

  return result;
}

/**
 * Extract the latest user text from a messages array.
 * Messages are from the openclaw agent conversation — typically objects with role/content.
 * Automatically strips metadata blocks.
 */
export function extractLatestUserText(messages: unknown[]): string {
  if (!messages || messages.length === 0) return "";

  // Walk backwards to find the last user message
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as Record<string, unknown>;
    if (msg?.role === "user") {
      const raw = extractTextContent(msg.content);
      return stripMetadataBlocks(raw);
    }
  }
  return "";
}

/**
 * Extract the latest assistant text from a messages array.
 * Strips tool calls and internal markers.
 */
export function extractLatestAssistantText(messages: unknown[]): string {
  if (!messages || messages.length === 0) return "";

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as Record<string, unknown>;
    if (msg?.role === "assistant") {
      const raw = extractTextContent(msg.content);
      // Strip NO_REPLY and MEDIA: lines
      return raw.replace(/^NO_REPLY$/gm, "").replace(/^MEDIA:.*$/gm, "").trim();
    }
  }
  return "";
}

/**
 * Extract text from a message content field.
 * Content can be a string, or an array of parts (each with type + text).
 */
export function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter(
        (p): p is { type: string; text: string } =>
          typeof p === "object" && p !== null && p.type === "text" && typeof p.text === "string",
      )
      .map((p) => p.text)
      .join("\n");
  }
  return "";
}

/**
 * Check if a message is a skippable command or pattern.
 */
export function isSkippableMessage(text: string, skipPatterns: string[]): boolean {
  const trimmed = text.trim();

  // Slash commands
  if (/^\/\w+/.test(trimmed)) return true;

  // Check against custom skip patterns (exact match or starts-with for slash commands)
  for (const pattern of skipPatterns) {
    if (pattern.startsWith("/")) {
      if (trimmed.startsWith(pattern)) return true;
    } else {
      if (trimmed === pattern) return true;
    }
  }

  return false;
}

/**
 * Check if a session key belongs to a cron or subagent session.
 */
export function isCronOrSubagentSession(
  sessionKey: string | undefined,
  skipPatterns: string[],
): boolean {
  if (!sessionKey) return false;
  return skipPatterns.some((pattern) => sessionKey.includes(pattern));
}

/**
 * Clean up a user text query for memory search.
 * Strips mentions, metadata, and normalizes whitespace.
 */
export function cleanQueryText(text: string): string {
  let q = text;

  // Strip @mentions (QQ-style: @xxx or CQ codes)
  q = q.replace(/\[CQ:[^\]]*\]/g, "");
  q = q.replace(/@\S+\s*/g, "");

  // Strip leading/trailing whitespace and collapse multiple spaces
  q = q.trim().replace(/\s+/g, " ");

  return q;
}
