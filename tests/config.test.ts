// ── Tests: config ───────────────────────────────────────────────────

import { describe, it, expect } from "vitest";
import { resolvePluginConfig, DEFAULT_RECALL, DEFAULT_CAPTURE } from "../src/config.js";

describe("resolvePluginConfig", () => {
  it("returns defaults when no config provided", () => {
    const cfg = resolvePluginConfig();
    expect(cfg.recall).toEqual(DEFAULT_RECALL);
    expect(cfg.capture).toEqual(DEFAULT_CAPTURE);
  });

  it("returns defaults for empty config", () => {
    const cfg = resolvePluginConfig({});
    expect(cfg.recall).toEqual(DEFAULT_RECALL);
    expect(cfg.capture).toEqual(DEFAULT_CAPTURE);
  });

  it("overrides specific recall settings", () => {
    const cfg = resolvePluginConfig({
      recall: { maxResults: 5, timeoutMs: 3000 },
    });
    expect(cfg.recall.maxResults).toBe(5);
    expect(cfg.recall.timeoutMs).toBe(3000);
    // Other fields stay default
    expect(cfg.recall.enabled).toBe(true);
    expect(cfg.recall.minQueryLength).toBe(DEFAULT_RECALL.minQueryLength);
  });

  it("overrides specific capture settings", () => {
    const cfg = resolvePluginConfig({
      capture: { mode: "rules", maxPerTurn: 5 },
    });
    expect(cfg.capture.mode).toBe("rules");
    expect(cfg.capture.maxPerTurn).toBe(5);
    expect(cfg.capture.enabled).toBe(true);
  });

  it("handles enabled=false", () => {
    const cfg = resolvePluginConfig({
      recall: { enabled: false },
      capture: { enabled: false },
    });
    expect(cfg.recall.enabled).toBe(false);
    expect(cfg.capture.enabled).toBe(false);
  });

  it("validates capture mode enum", () => {
    const cfg = resolvePluginConfig({
      capture: { mode: "invalid_mode" },
    });
    // Should fall back to default
    expect(cfg.capture.mode).toBe("hybrid");
  });

  it("overrides skipPatterns array", () => {
    const cfg = resolvePluginConfig({
      recall: { skipPatterns: ["custom1", "custom2"] },
    });
    expect(cfg.recall.skipPatterns).toEqual(["custom1", "custom2"]);
  });

  it("overrides capture skip session patterns", () => {
    const cfg = resolvePluginConfig({
      capture: { skipSessionPatterns: [":test:"] },
    });
    expect(cfg.capture.skipSessionPatterns).toEqual([":test:"]);
  });

  it("overrides llmModel", () => {
    const cfg = resolvePluginConfig({
      capture: { llmModel: "newapi-openai/gpt-5-mini" },
    });
    expect(cfg.capture.llmModel).toBe("newapi-openai/gpt-5-mini");
  });
});
