// ── Tests: capture-rules ────────────────────────────────────────────

import { describe, it, expect } from "vitest";
import { extractByRules, CAPTURE_PATTERNS } from "../src/capture-rules.js";

describe("extractByRules", () => {
  it("captures preference statements", () => {
    const result = extractByRules("我喜欢吃火锅", "好的，记住了");
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((r) => r.includes("我喜欢吃火锅"))).toBe(true);
  });

  it("captures explicit remember requests", () => {
    const result = extractByRules("记住以后叫我小明", "好的我记下了");
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((r) => r.includes("记住") || r.includes("小明"))).toBe(true);
  });

  it("captures personal info", () => {
    const result = extractByRules("我叫张三", "你好张三");
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((r) => r.includes("我叫张三"))).toBe(true);
  });

  it("captures correction pairs", () => {
    const result = extractByRules("不是红色的，应该是蓝色的", "好的，明白了");
    expect(result.length).toBeGreaterThan(0);
  });

  it("captures scheduling context", () => {
    const result = extractByRules("每天早上8点提醒我喝水", "好的");
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((r) => r.includes("提醒"))).toBe(true);
  });

  it("captures when bot acknowledges remembering", () => {
    const result = extractByRules("以后多用emoji", "好的，我记住了");
    // The "bot" source pattern should match and extract the user's request
    expect(result.length).toBeGreaterThan(0);
  });

  it("returns empty for casual chat", () => {
    const result = extractByRules("哈哈", "😂");
    expect(result).toEqual([]);
  });

  it("returns empty for very short messages", () => {
    // "hi" doesn't match any patterns
    const result = extractByRules("hi", "hello");
    expect(result).toEqual([]);
  });

  it("handles multi-sentence user text", () => {
    const result = extractByRules(
      "今天天气真好。我喜欢温暖的天气。你觉得呢？",
      "是啊",
    );
    expect(result.length).toBeGreaterThan(0);
    // Should extract the sentence with "我喜欢"
    expect(result.some((r) => r.includes("我喜欢温暖的天气"))).toBe(true);
  });

  it("captures dislikes", () => {
    const result = extractByRules("我讨厌下雨天", "理解");
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((r) => r.includes("我讨厌下雨天"))).toBe(true);
  });

  it("captures 'next time' requests", () => {
    const result = extractByRules("下次回复用中文", "好的没问题");
    expect(result.length).toBeGreaterThan(0);
  });

  it("truncates very long sentences", () => {
    const longText = "我喜欢" + "很长很长的描述".repeat(50);
    const result = extractByRules(longText, "好的");
    expect(result.length).toBeGreaterThan(0);
    // Should be truncated to 200 chars
    for (const r of result) {
      expect(r.length).toBeLessThanOrEqual(200);
    }
  });
});

describe("CAPTURE_PATTERNS", () => {
  it("has at least 5 patterns defined", () => {
    expect(CAPTURE_PATTERNS.length).toBeGreaterThanOrEqual(5);
  });

  it("all patterns have required fields", () => {
    for (const p of CAPTURE_PATTERNS) {
      expect(p.match).toBeInstanceOf(RegExp);
      expect(["user", "bot"]).toContain(p.source);
      expect(["full_sentence", "correction_pair", "preceding_user_request"]).toContain(
        p.extract,
      );
    }
  });
});
