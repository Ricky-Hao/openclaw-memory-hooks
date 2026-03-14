// ── Tests: capture-llm ──────────────────────────────────────────────

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { extractByLlm, resolveLlmProvider, parseJsonArray } from "../src/capture-llm.js";

describe("parseJsonArray", () => {
  it("parses a valid JSON array", () => {
    expect(parseJsonArray('["a", "b", "c"]')).toEqual(["a", "b", "c"]);
  });

  it("extracts array from surrounding text", () => {
    expect(parseJsonArray('Here is the output: ["fact1", "fact2"]')).toEqual([
      "fact1",
      "fact2",
    ]);
  });

  it("returns empty for empty array", () => {
    expect(parseJsonArray("[]")).toEqual([]);
  });

  it("returns empty for empty string", () => {
    expect(parseJsonArray("")).toEqual([]);
  });

  it("returns empty for invalid JSON", () => {
    expect(parseJsonArray("not json")).toEqual([]);
  });

  it("filters out non-string elements", () => {
    expect(parseJsonArray('[1, "valid", null, "also valid", true]')).toEqual([
      "valid",
      "also valid",
    ]);
  });

  it("filters out empty strings", () => {
    expect(parseJsonArray('["a", "", "  ", "b"]')).toEqual(["a", "b"]);
  });

  it("handles newlines in JSON", () => {
    const text = `[\n  "fact one",\n  "fact two"\n]`;
    expect(parseJsonArray(text)).toEqual(["fact one", "fact two"]);
  });
});

describe("resolveLlmProvider", () => {
  const config = {
    models: {
      providers: {
        "newapi-anthropic": {
          baseUrl: "https://api.example.com",
          apiKey: "sk-test-123",
          api: "anthropic-messages",
        },
        "newapi-openai": {
          baseUrl: "https://api.openai.example.com/v1",
          apiKey: "sk-openai-test",
          api: "openai-completions",
        },
      },
    },
  };

  it("resolves anthropic provider", () => {
    const result = resolveLlmProvider("newapi-anthropic/claude-haiku-4-5", config);
    expect(result).toEqual({
      baseUrl: "https://api.example.com",
      apiKey: "sk-test-123",
      api: "anthropic-messages",
    });
  });

  it("resolves openai provider", () => {
    const result = resolveLlmProvider("newapi-openai/gpt-5-mini", config);
    expect(result).toEqual({
      baseUrl: "https://api.openai.example.com/v1",
      apiKey: "sk-openai-test",
      api: "openai-completions",
    });
  });

  it("returns null for unknown provider", () => {
    expect(resolveLlmProvider("unknown-provider/model", config)).toBeNull();
  });

  it("returns null for invalid model format (no slash)", () => {
    expect(resolveLlmProvider("justmodel", config)).toBeNull();
  });

  it("returns null when config has no models", () => {
    expect(resolveLlmProvider("newapi-anthropic/model", {})).toBeNull();
  });

  it("returns null when provider has no apiKey", () => {
    const cfg = {
      models: {
        providers: {
          "test-provider": { baseUrl: "http://localhost", api: "openai-completions" },
        },
      },
    };
    expect(resolveLlmProvider("test-provider/model", cfg)).toBeNull();
  });
});

describe("extractByLlm", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("returns empty when provider cannot be resolved", async () => {
    const result = await extractByLlm({
      userText: "我喜欢吃火锅",
      botReply: "好的",
      llmModel: "unknown/model",
      config: {},
    });
    expect(result).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("calls OpenAI-compatible API and parses result", async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '["用户喜欢吃火锅"]' } }],
        }),
        { status: 200 },
      ),
    );

    const result = await extractByLlm({
      userText: "我喜欢吃火锅",
      botReply: "好的，记住了",
      llmModel: "newapi-openai/gpt-5-mini",
      config: {
        models: {
          providers: {
            "newapi-openai": {
              baseUrl: "https://api.test.com/v1",
              apiKey: "sk-test",
              api: "openai-completions",
            },
          },
        },
      },
    });

    expect(result).toEqual(["用户喜欢吃火锅"]);
    expect(fetchSpy).toHaveBeenCalledOnce();

    const callArgs = fetchSpy.mock.calls[0];
    expect(callArgs[0]).toBe("https://api.test.com/v1/chat/completions");
  });

  it("calls Anthropic API for anthropic model", async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          content: [{ type: "text", text: '["用户名叫小明"]' }],
        }),
        { status: 200 },
      ),
    );

    const result = await extractByLlm({
      userText: "我叫小明",
      botReply: "你好小明",
      llmModel: "newapi-anthropic/claude-haiku-4-5",
      config: {
        models: {
          providers: {
            "newapi-anthropic": {
              baseUrl: "https://api.anthropic.test.com",
              apiKey: "sk-ant-test",
              api: "anthropic-messages",
            },
          },
        },
      },
    });

    expect(result).toEqual(["用户名叫小明"]);
    const callArgs = fetchSpy.mock.calls[0];
    expect(callArgs[0]).toBe("https://api.anthropic.test.com/v1/messages");
  });

  it("returns empty on API error", async () => {
    fetchSpy.mockResolvedValueOnce(new Response("Internal Server Error", { status: 500 }));

    const result = await extractByLlm({
      userText: "我喜欢猫",
      botReply: "猫很可爱",
      llmModel: "newapi-openai/gpt-5-mini",
      config: {
        models: {
          providers: {
            "newapi-openai": {
              baseUrl: "https://api.test.com/v1",
              apiKey: "sk-test",
              api: "openai-completions",
            },
          },
        },
      },
    });

    expect(result).toEqual([]);
  });

  it("returns empty on network error", async () => {
    fetchSpy.mockRejectedValueOnce(new Error("network error"));

    const result = await extractByLlm({
      userText: "test",
      botReply: "test",
      llmModel: "newapi-openai/gpt-5-mini",
      config: {
        models: {
          providers: {
            "newapi-openai": {
              baseUrl: "http://localhost:9999/v1",
              apiKey: "sk-test",
              api: "openai-completions",
            },
          },
        },
      },
    });

    expect(result).toEqual([]);
  });
});
