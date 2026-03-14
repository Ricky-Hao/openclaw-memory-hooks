// ── Tests: capture-hook ─────────────────────────────────────────────

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { handleCaptureHook } from "../src/capture-hook.js";
import * as memoryIo from "../src/memory-io.js";
import * as captureRules from "../src/capture-rules.js";
import * as captureLlm from "../src/capture-llm.js";
import type { CaptureConfig } from "../src/types.js";

const DEFAULT_CAPTURE_CONFIG: CaptureConfig = {
  enabled: true,
  mode: "hybrid",
  llmModel: "newapi-anthropic/claude-haiku-4-5",
  maxPerTurn: 3,
  skipSessionPatterns: [":cron:", ":subagent:"],
};

const mockMessages = [
  { role: "system", content: "You are helpful." },
  { role: "user", content: "我喜欢吃火锅，记住了" },
  { role: "assistant", content: "好的，我记住了！你喜欢吃火锅。" },
];

describe("handleCaptureHook", () => {
  let appendSpy: ReturnType<typeof vi.spyOn>;
  let readMemorySpy: ReturnType<typeof vi.spyOn>;
  let readTodaySpy: ReturnType<typeof vi.spyOn>;
  let rulesSpy: ReturnType<typeof vi.spyOn>;
  let llmSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    appendSpy = vi.spyOn(memoryIo, "appendToDailyNote").mockResolvedValue(undefined);
    readMemorySpy = vi.spyOn(memoryIo, "readMemoryFile").mockResolvedValue("");
    readTodaySpy = vi.spyOn(memoryIo, "readTodayDailyNote").mockResolvedValue("");
    rulesSpy = vi.spyOn(captureRules, "extractByRules");
    llmSpy = vi.spyOn(captureLlm, "extractByLlm").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("captures rules + LLM in hybrid mode (LLM takes priority)", async () => {
    rulesSpy.mockReturnValue(["用户喜欢吃火锅"]);
    llmSpy.mockResolvedValue(["用户要求记住火锅偏好"]);

    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: DEFAULT_CAPTURE_CONFIG,
      config: {},
      success: true,
    });

    expect(rulesSpy).toHaveBeenCalled();
    expect(llmSpy).toHaveBeenCalled();
    // In hybrid mode, LLM results replace rule results when LLM returns non-empty
    expect(appendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceDir: "/tmp/test-workspace",
        memories: expect.arrayContaining(["用户要求记住火锅偏好"]),
      }),
    );
  });

  it("only uses rules in 'rules' mode", async () => {
    rulesSpy.mockReturnValue(["rule memory"]);

    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: { ...DEFAULT_CAPTURE_CONFIG, mode: "rules" },
      config: {},
      success: true,
    });

    expect(rulesSpy).toHaveBeenCalled();
    expect(llmSpy).not.toHaveBeenCalled();
    expect(appendSpy).toHaveBeenCalled();
  });

  it("only uses LLM in 'llm' mode", async () => {
    llmSpy.mockResolvedValue(["llm memory"]);

    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: { ...DEFAULT_CAPTURE_CONFIG, mode: "llm" },
      config: {},
      success: true,
    });

    expect(rulesSpy).not.toHaveBeenCalled();
    expect(llmSpy).toHaveBeenCalled();
    expect(appendSpy).toHaveBeenCalled();
  });

  it("does nothing when disabled", async () => {
    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: { ...DEFAULT_CAPTURE_CONFIG, enabled: false },
      config: {},
      success: true,
    });

    expect(rulesSpy).not.toHaveBeenCalled();
    expect(llmSpy).not.toHaveBeenCalled();
    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("skips cron sessions", async () => {
    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "agent:main:cron:daily",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: DEFAULT_CAPTURE_CONFIG,
      config: {},
      success: true,
    });

    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("skips subagent sessions", async () => {
    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "agent:main:subagent:abc",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: DEFAULT_CAPTURE_CONFIG,
      config: {},
      success: true,
    });

    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("skips when success is false", async () => {
    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: DEFAULT_CAPTURE_CONFIG,
      config: {},
      success: false,
    });

    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("skips when no workspaceDir", async () => {
    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      captureConfig: DEFAULT_CAPTURE_CONFIG,
      config: {},
      success: true,
    });

    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("skips when no user text found", async () => {
    await handleCaptureHook({
      messages: [
        { role: "system", content: "sys" },
        { role: "assistant", content: "hello" },
      ],
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: DEFAULT_CAPTURE_CONFIG,
      config: {},
      success: true,
    });

    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("deduplicates against existing memory", async () => {
    readMemorySpy.mockResolvedValue("用户喜欢吃火锅");
    rulesSpy.mockReturnValue(["用户喜欢吃火锅", "用户要求记住"]);

    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: { ...DEFAULT_CAPTURE_CONFIG, mode: "rules" },
      config: {},
      success: true,
    });

    // Should have deduped "用户喜欢吃火锅"
    if (appendSpy.mock.calls.length > 0) {
      const written = appendSpy.mock.calls[0][0].memories;
      expect(written).not.toContain("用户喜欢吃火锅");
    }
  });

  it("respects maxPerTurn limit", async () => {
    rulesSpy.mockReturnValue(["mem1", "mem2", "mem3", "mem4", "mem5"]);

    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: { ...DEFAULT_CAPTURE_CONFIG, mode: "rules", maxPerTurn: 2 },
      config: {},
      success: true,
    });

    if (appendSpy.mock.calls.length > 0) {
      const written = appendSpy.mock.calls[0][0].memories;
      expect(written.length).toBeLessThanOrEqual(2);
    }
  });

  it("does not write when all memories are empty after dedup", async () => {
    readMemorySpy.mockResolvedValue("mem1\nmem2");
    rulesSpy.mockReturnValue(["mem1", "mem2"]);

    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: { ...DEFAULT_CAPTURE_CONFIG, mode: "rules" },
      config: {},
      success: true,
    });

    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("handles LLM errors gracefully", async () => {
    rulesSpy.mockReturnValue(["rule fact"]);
    llmSpy.mockRejectedValue(new Error("LLM error"));

    const loggerSpy = { info: vi.fn(), error: vi.fn() };

    await handleCaptureHook({
      messages: mockMessages,
      sessionKey: "qq:group:123",
      workspaceDir: "/tmp/test-workspace",
      captureConfig: DEFAULT_CAPTURE_CONFIG,
      config: {},
      success: true,
      logger: loggerSpy,
    });

    // Should still write the rule-based memory
    expect(appendSpy).toHaveBeenCalled();
    expect(loggerSpy.error).toHaveBeenCalled();
  });
});
