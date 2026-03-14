// ── Tests: text-utils ───────────────────────────────────────────────

import { describe, it, expect } from "vitest";
import {
  extractUserTextFromPrompt,
  extractLatestUserText,
  extractLatestAssistantText,
  extractTextContent,
  isSkippableMessage,
  isCronOrSubagentSession,
  cleanQueryText,
} from "../src/text-utils.js";

describe("extractUserTextFromPrompt", () => {
  it("returns empty for empty input", () => {
    expect(extractUserTextFromPrompt("")).toBe("");
    expect(extractUserTextFromPrompt("  ")).toBe("");
  });

  it("strips conversation info blocks", () => {
    const prompt = `Conversation info (untrusted metadata):\n\`\`\`json\n{"message_id":"qq_123","sender":"RickyHao"}\n\`\`\`\n\n你好呀`;
    expect(extractUserTextFromPrompt(prompt)).toBe("你好呀");
  });

  it("strips group chat history context", () => {
    const prompt = [
      "Chat history since last reply (untrusted, for context only):",
      "```json",
      '[{"sender":"张三","body":"吃饭了吗"},{"sender":"李四","body":"还没"}]',
      "```",
      "",
      "你好啊，今天天气怎么样？",
    ].join("\n");
    expect(extractUserTextFromPrompt(prompt)).toBe("你好啊，今天天气怎么样？");
  });

  it("strips memory injection blocks", () => {
    const prompt = [
      "[Memory — auto-recalled, for reference only]",
      "• some memory snippet",
      "[/Memory]",
      "今天吃什么",
    ].join("\n");
    expect(extractUserTextFromPrompt(prompt)).toBe("今天吃什么");
  });

  it("handles combined metadata and returns clean text", () => {
    const prompt = [
      "Conversation info (untrusted metadata):",
      "```json",
      '{"message_id":"qq_123"}',
      "```",
      "",
      "Sender (untrusted metadata):",
      "```json",
      '{"label":"RickyHao"}',
      "```",
      "",
      "Chat history since last reply (untrusted, for context only):",
      "```json",
      '[{"sender":"a","body":"hi"}]',
      "```",
      "",
      "[Memory — auto-recalled, for reference only]",
      "• old stuff",
      "[/Memory]",
      "",
      "我想要一杯咖啡",
    ].join("\n");
    expect(extractUserTextFromPrompt(prompt)).toBe("我想要一杯咖啡");
  });

  it("returns plain text unchanged", () => {
    expect(extractUserTextFromPrompt("你好世界")).toBe("你好世界");
  });
});

describe("extractLatestUserText", () => {
  it("returns empty for empty messages", () => {
    expect(extractLatestUserText([])).toBe("");
  });

  it("extracts last user message text", () => {
    const messages = [
      { role: "system", content: "You are helpful." },
      { role: "user", content: "第一条消息" },
      { role: "assistant", content: "好的" },
      { role: "user", content: "第二条消息" },
    ];
    expect(extractLatestUserText(messages)).toBe("第二条消息");
  });

  it("handles array content parts", () => {
    const messages = [
      {
        role: "user",
        content: [
          { type: "text", text: "看这个" },
          { type: "image_url", url: "http://example.com/img.jpg" },
          { type: "text", text: "好看吗" },
        ],
      },
    ];
    expect(extractLatestUserText(messages)).toBe("看这个\n好看吗");
  });
});

describe("extractLatestAssistantText", () => {
  it("returns empty for no assistant messages", () => {
    const messages = [{ role: "user", content: "hello" }];
    expect(extractLatestAssistantText(messages)).toBe("");
  });

  it("extracts last assistant message", () => {
    const messages = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "你好" },
      { role: "user", content: "bye" },
      { role: "assistant", content: "再见" },
    ];
    expect(extractLatestAssistantText(messages)).toBe("再见");
  });
});

describe("extractTextContent", () => {
  it("handles string content", () => {
    expect(extractTextContent("hello")).toBe("hello");
  });

  it("handles array content", () => {
    const content = [
      { type: "text", text: "a" },
      { type: "image_url", url: "x" },
      { type: "text", text: "b" },
    ];
    expect(extractTextContent(content)).toBe("a\nb");
  });

  it("handles null/undefined", () => {
    expect(extractTextContent(null)).toBe("");
    expect(extractTextContent(undefined)).toBe("");
  });
});

describe("isSkippableMessage", () => {
  const patterns = ["看看猫", "看猫", "/reset", "/status", "/new", "/model"];

  it("skips slash commands", () => {
    expect(isSkippableMessage("/reset", patterns)).toBe(true);
    expect(isSkippableMessage("/new session", patterns)).toBe(true);
    expect(isSkippableMessage("/status", patterns)).toBe(true);
    expect(isSkippableMessage("/model gpt-5", patterns)).toBe(true);
  });

  it("skips exact pattern matches", () => {
    expect(isSkippableMessage("看看猫", patterns)).toBe(true);
    expect(isSkippableMessage("看猫", patterns)).toBe(true);
  });

  it("does not skip normal messages", () => {
    expect(isSkippableMessage("今天天气怎么样", patterns)).toBe(false);
    expect(isSkippableMessage("我想吃火锅", patterns)).toBe(false);
    expect(isSkippableMessage("看看猫的照片在哪", patterns)).toBe(false);
  });

  it("skips any slash command even if not in patterns", () => {
    expect(isSkippableMessage("/help", [])).toBe(true);
    expect(isSkippableMessage("/unknown_cmd", [])).toBe(true);
  });
});

describe("isCronOrSubagentSession", () => {
  const patterns = [":cron:", ":subagent:"];

  it("detects cron sessions", () => {
    expect(isCronOrSubagentSession("agent:main:cron:daily", patterns)).toBe(true);
  });

  it("detects subagent sessions", () => {
    expect(isCronOrSubagentSession("agent:main:subagent:123", patterns)).toBe(true);
  });

  it("passes normal sessions", () => {
    expect(isCronOrSubagentSession("qq:group:123456", patterns)).toBe(false);
  });

  it("handles undefined", () => {
    expect(isCronOrSubagentSession(undefined, patterns)).toBe(false);
  });
});

describe("cleanQueryText", () => {
  it("strips CQ codes", () => {
    expect(cleanQueryText("[CQ:at,qq=12345] 你好")).toBe("你好");
  });

  it("strips @mentions", () => {
    expect(cleanQueryText("@瑶瑶 今天天气好吗")).toBe("今天天气好吗");
  });

  it("normalizes whitespace", () => {
    expect(cleanQueryText("  hello   world  ")).toBe("hello world");
  });

  it("handles combined cleanup", () => {
    expect(cleanQueryText("[CQ:at,qq=111] @bot  你好  世界 ")).toBe("你好 世界");
  });
});
