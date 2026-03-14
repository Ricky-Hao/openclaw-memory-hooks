// ── Tests: recall-hook ──────────────────────────────────────────────

import { describe, it, expect, vi } from "vitest";
import { handleRecallHook, formatMemoryContext } from "../src/recall-hook.js";
import type { MemorySearchResult, RecallConfig } from "../src/types.js";

const DEFAULT_RECALL_CONFIG: RecallConfig = {
  enabled: true,
  maxResults: 3,
  maxCharsPerResult: 200,
  timeoutMs: 2000,
  minQueryLength: 5,
  minScore: 0.3,
  skipPatterns: ["看看猫", "看猫", "/reset", "/status", "/new", "/model"],
};

const mockResults: MemorySearchResult[] = [
  {
    path: "memory/MEMORY.md",
    startLine: 1,
    endLine: 1,
    score: 0.85,
    snippet: "用户A喜欢温柔可爱风格、某种特定风格、说话带喵",
    source: "memory",
  },
  {
    path: "memory/2026-03-10.md",
    startLine: 5,
    endLine: 5,
    score: 0.72,
    snippet: "浜寿司排名：1.火炎芝士牛肉 2.烤肉风味牛肉",
    source: "memory",
  },
];

function createMockSearch(results: MemorySearchResult[] = mockResults) {
  return vi.fn().mockResolvedValue(results);
}

describe("handleRecallHook", () => {
  it("injects memory context for a normal query", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "你还记得我喜欢什么风格吗？",
      agentId: "group-bot",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeDefined();
    expect(result!.prependContext).toContain("[Memory");
    expect(result!.prependContext).toContain("用户A喜欢温柔可爱风格");
    expect(result!.prependContext).toContain("浜寿司排名");
    expect(searchFn).toHaveBeenCalledOnce();
  });

  it("passes correct search params", async () => {
    const searchFn = createMockSearch();
    await handleRecallHook({
      prompt: "我之前说过什么喜欢的食物",
      agentId: "main",
      config: { some: "config" },
      recallConfig: { ...DEFAULT_RECALL_CONFIG, maxResults: 5, minScore: 0.5 },
      searchFn,
    });

    expect(searchFn).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: "main",
        maxResults: 5,
        minScore: 0.5,
      }),
    );
  });

  it("returns void when disabled", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "你好",
      agentId: "main",
      config: {},
      recallConfig: { ...DEFAULT_RECALL_CONFIG, enabled: false },
      searchFn,
    });

    expect(result).toBeUndefined();
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("returns void for cron sessions", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "检查健康状态",
      agentId: "main",
      sessionKey: "agent:main:cron:daily",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("returns void for subagent sessions", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "执行子任务",
      agentId: "main",
      sessionKey: "agent:main:subagent:abc",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("returns void for trigger=cron", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "定时任务执行",
      agentId: "main",
      trigger: "cron",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
  });

  it("returns void for trigger=memory", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "memory flush",
      agentId: "main",
      trigger: "memory",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
  });

  it("skips when query is too short", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "嗯",
      agentId: "main",
      config: {},
      recallConfig: { ...DEFAULT_RECALL_CONFIG, minQueryLength: 5 },
      searchFn,
    });

    expect(result).toBeUndefined();
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("skips for skip patterns (看看猫)", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "看看猫",
      agentId: "main",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("skips for slash commands", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "/reset",
      agentId: "main",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("returns void when search returns empty", async () => {
    const searchFn = createMockSearch([]);
    const result = await handleRecallHook({
      prompt: "今天中午吃什么好呢",
      agentId: "main",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
  });

  it("returns void when no agentId", async () => {
    const searchFn = createMockSearch();
    const result = await handleRecallHook({
      prompt: "你好世界测试一下",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("handles search timeout gracefully", async () => {
    const searchFn = vi
      .fn()
      .mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(mockResults), 5000)));

    const result = await handleRecallHook({
      prompt: "测试超时的情况会怎么样",
      agentId: "main",
      config: {},
      recallConfig: { ...DEFAULT_RECALL_CONFIG, timeoutMs: 50 },
      searchFn,
    });

    expect(result).toBeUndefined();
  });

  it("handles search error gracefully", async () => {
    const searchFn = vi.fn().mockRejectedValue(new Error("search failed"));

    const result = await handleRecallHook({
      prompt: "搜索出错了会怎么样呢",
      agentId: "main",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    expect(result).toBeUndefined();
  });

  it("cleans query text (strips mentions)", async () => {
    const searchFn = createMockSearch();
    await handleRecallHook({
      prompt: "[CQ:at,qq=12345] 你还记得我的名字吗",
      agentId: "main",
      config: {},
      recallConfig: DEFAULT_RECALL_CONFIG,
      searchFn,
    });

    const query = searchFn.mock.calls[0]?.[0]?.query;
    expect(query).not.toContain("CQ:at");
    expect(query).toContain("记得");
  });
});

describe("formatMemoryContext", () => {
  it("formats results into a memory block", () => {
    const ctx = formatMemoryContext(mockResults, 200);
    expect(ctx).toContain("[Memory — auto-recalled, for reference only]");
    expect(ctx).toContain("[/Memory]");
    expect(ctx).toContain("• 用户A喜欢温柔可爱风格");
    expect(ctx).toContain("• 浜寿司排名");
  });

  it("returns empty for no results", () => {
    expect(formatMemoryContext([], 200)).toBe("");
  });

  it("truncates long snippets", () => {
    const results: MemorySearchResult[] = [
      {
        path: "test.md",
        startLine: 1,
        endLine: 1,
        score: 0.9,
        snippet: "x".repeat(300),
        source: "memory",
      },
    ];
    const ctx = formatMemoryContext(results, 100);
    // Each line should be truncated
    const lines = ctx.split("\n").filter((l) => l.startsWith("•"));
    for (const line of lines) {
      // "• " prefix is 2 chars, so snippet part should be <= 100
      expect(line.length).toBeLessThanOrEqual(103); // "• " + 100 chars + "..."
    }
  });

  it("collapses whitespace in snippets", () => {
    const results: MemorySearchResult[] = [
      {
        path: "test.md",
        startLine: 1,
        endLine: 1,
        score: 0.9,
        snippet: "hello   world\n  foo",
        source: "memory",
      },
    ];
    const ctx = formatMemoryContext(results, 200);
    expect(ctx).toContain("hello world foo");
  });
});
