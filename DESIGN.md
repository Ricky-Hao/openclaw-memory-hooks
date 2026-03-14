# DESIGN: openclaw-memory-hooks Plugin

## Overview

An OpenClaw plugin that hooks into the agent lifecycle to provide automatic memory recall (before each turn) and automatic memory capture (after each turn), without requiring extra LLM tool calls for recall.

## Goals

1. **Auto-recall**: Inject relevant memories into every prompt via `before_prompt_build` hook — zero extra LLM calls
2. **Auto-capture**: Extract memorable information after each turn via `agent_end` hook — async, non-blocking
3. **LLM-powered capture**: Use a lightweight model (haiku) to extract memories more accurately than rule-based matching
4. **Memory consolidation**: Integrate with existing daily distill cron for periodic cleanup

## Architecture

```
User message arrives
    ↓
[before_prompt_build hook] ← RECALL
    → Extract query from user message (text processing, no LLM)
    → Call memory-core search API (hybrid: BM25 + vector)
    → Inject top results as prependContext
    → Adds ~300-500ms latency (embedding API), zero LLM calls
    ↓
LLM generates reply (prompt already contains relevant memories)
    ↓
[agent_end hook] ← CAPTURE
    → Receive full conversation (user message + bot reply)
    → Phase 1: Rule-based extraction (fast, free)
    → Phase 2: LLM extraction via haiku/gpt-5-mini (async, ~$0.001/turn)
    → Write to memory/YYYY-MM-DD.md
    → Fire-and-forget, does not block message delivery
```

## Hook: before_prompt_build (Recall)

### Input
The hook receives an event object with:
- `prompt`: The full prompt being built (includes user message)
- `sessionKey`: Current session key
- `agentId`: Current agent ID
- `workspaceDir`: Agent workspace directory
- `config`: Full OpenClaw config

### Output
Return value merged into prompt build:
```typescript
{
  prependContext?: string;  // Injected after system prompt, before conversation
}
```

### Implementation

```typescript
async function handleBeforePromptBuild(event, ctx) {
  const config = resolvePluginConfig(ctx);
  if (!config.recall.enabled) return;

  // 1. Extract user message text from the prompt
  const userText = extractLatestUserText(event.prompt);
  if (!userText || userText.length < config.recall.minQueryLength) return;

  // 2. Skip certain patterns (commands, empty @, "看看猫" etc.)
  if (isSkippableMessage(userText)) return;

  // 3. Search memory via memory-core internal API
  const results = await searchMemoryWithTimeout({
    query: userText,
    agentId: event.agentId,
    workspaceDir: event.workspaceDir,
    maxResults: config.recall.maxResults,
    timeoutMs: config.recall.timeoutMs,
  });

  if (!results || results.length === 0) return;

  // 4. Format and inject
  const context = formatMemoryContext(results, config.recall.maxCharsPerResult);
  return { prependContext: context };
}
```

### Query Extraction Strategy

1. Strip metadata blocks (conversation info JSON)
2. Strip group chat history context (the `[以下是群聊中最近的20条消息]` block)
3. Extract the actual user text after all metadata
4. If text is a simple command ("看看猫", "/reset", "/status"), skip
5. Use the raw user text as search query — let the embedding model handle semantics

### Injection Format

```
[Memory — auto-recalled, for reference only]
• 用户A喜欢温柔可爱风格、某种特定风格、说话带喵
• 浜寿司排名：1.火炎芝士牛肉 2.烤肉风味牛肉
[/Memory]
```

### Safeguards

- Max 3 results, max 200 chars each, total max ~800 tokens
- Search timeout: 2000ms — if exceeded, silently skip (don't block reply)
- Skip if memory index not initialized (returns empty gracefully)
- Skip for cron-triggered sessions (isCronSessionKey check)
- Skip for subagent sessions
- Skip if user text < minQueryLength (default: 5 chars)
- Memory search score threshold: only include results with score > 0.3

## Hook: agent_end (Capture)

### Input
The hook receives an event object with:
- `messages`: Full conversation history for this turn
- `sessionKey`: Current session key
- `agentId`: Current agent ID
- `workspaceDir`: Agent workspace directory
- `usage`: Token usage stats
- `config`: Full OpenClaw config

### Implementation

```typescript
async function handleAgentEnd(event, ctx) {
  const config = resolvePluginConfig(ctx);
  if (!config.capture.enabled) return;

  // Skip cron/subagent sessions
  if (isCronSessionKey(event.sessionKey)) return;
  if (isSubagentSessionKey(event.sessionKey)) return;

  const userText = extractLatestUserText(event.messages);
  const botReply = extractLatestAssistantText(event.messages);
  if (!userText || !botReply) return;

  let memories: string[] = [];

  // Phase 1: Rule-based extraction (always runs, fast)
  memories.push(...extractByRules(userText, botReply));

  // Phase 2: LLM extraction (if enabled)
  if (config.capture.mode === "llm" || config.capture.mode === "hybrid") {
    const llmMemories = await extractByLlm({
      userText,
      botReply,
      agentId: event.agentId,
      config,
    });
    memories.push(...llmMemories);
  }

  // Deduplicate
  memories = deduplicateMemories(memories);

  // Limit
  memories = memories.slice(0, config.capture.maxPerTurn);

  if (memories.length === 0) return;

  // Write to daily note (async, fire-and-forget)
  await appendToDailyNote({
    workspaceDir: event.workspaceDir,
    memories,
  });
}
```

### Rule-Based Extraction (Phase 1)

Pattern matching on user message + bot reply:

```typescript
const CAPTURE_PATTERNS = [
  // User explicitly asks to remember
  { match: /记住|别忘了|以后|下次/,  source: "user", extract: "full_sentence" },
  // User states a preference
  { match: /我喜欢|我不喜欢|我讨厌|我爱|我想要/,  source: "user", extract: "full_sentence" },
  // User corrects the bot
  { match: /不是|不对|错了|应该是/,  source: "user", extract: "correction_pair" },
  // Bot acknowledges remembering
  { match: /记住了|好的.*记|我记下/,  source: "bot", extract: "preceding_user_request" },
  // User provides personal info
  { match: /我叫|我是|我的.*是|我在/,  source: "user", extract: "full_sentence" },
  // Scheduling/reminder context
  { match: /每天|每周|定时|提醒我/,  source: "user", extract: "full_sentence" },
];
```

### LLM-Based Extraction (Phase 2)

Use a lightweight model to extract memories:

```typescript
async function extractByLlm(params) {
  const prompt = `You are a memory extraction system. Given this conversation turn, extract 0-3 facts worth remembering long-term. Output JSON array of strings. If nothing worth remembering, output [].

Rules:
- Only extract durable facts (preferences, corrections, personal info, agreements)
- Skip transient chatter, greetings, jokes with no lasting value
- Each fact should be a single concise sentence in Chinese
- Do NOT include sensitive credentials or private data

User: ${params.userText}
Bot: ${params.botReply}

Output:`;

  const result = await callLightweightLlm({
    model: params.config.capture.llmModel, // default: haiku
    prompt,
    maxTokens: 200,
    temperature: 0,
  });

  return parseJsonArray(result);
}
```

**Model selection**: Use the cheapest available model. Priority:
1. `newapi-anthropic/claude-haiku-4-5` (~$0.001/call)
2. `newapi-openai/gpt-5-mini` (~$0.0005/call)
3. Configurable via `capture.llmModel`

**Calling the LLM**: The plugin needs to make a direct API call, not go through the agent loop. Use the same provider/API key from the openclaw config. This is a simple single-turn completion, not a tool-using agent call.

### Deduplication

Before writing, check against existing MEMORY.md content:

```typescript
async function deduplicateMemories(memories, workspaceDir) {
  const existingContent = await readFile(join(workspaceDir, "MEMORY.md")).catch(() => "");
  return memories.filter(m => {
    // Simple substring check — if the core fact already exists, skip
    const normalized = m.toLowerCase().trim();
    return !existingContent.toLowerCase().includes(normalized);
  });
}
```

### Write Format

Append to `memory/YYYY-MM-DD.md`:

```markdown
## 12:35 — auto-captured
- 用户A要求以后多用五颜六色的爱心emoji
- 妈妈最近在关注孕期咖啡因摄入量
```

## Plugin Manifest (openclaw.plugin.json)

```json
{
  "name": "openclaw-memory-hooks",
  "version": "0.1.0",
  "description": "Automatic memory recall and capture hooks for OpenClaw agents",
  "main": "dist/index.js",
  "openclaw": {
    "type": "extension",
    "hooks": ["before_prompt_build", "agent_end"]
  },
  "config": {
    "type": "object",
    "properties": {
      "recall": {
        "type": "object",
        "properties": {
          "enabled": { "type": "boolean", "default": true },
          "maxResults": { "type": "number", "default": 3 },
          "maxCharsPerResult": { "type": "number", "default": 200 },
          "timeoutMs": { "type": "number", "default": 2000 },
          "minQueryLength": { "type": "number", "default": 5 },
          "minScore": { "type": "number", "default": 0.3 },
          "skipPatterns": {
            "type": "array",
            "items": { "type": "string" },
            "default": ["看看猫", "看猫", "/reset", "/status", "/new", "/model"]
          }
        }
      },
      "capture": {
        "type": "object",
        "properties": {
          "enabled": { "type": "boolean", "default": true },
          "mode": {
            "type": "string",
            "enum": ["rules", "llm", "hybrid"],
            "default": "hybrid"
          },
          "llmModel": { "type": "string", "default": "newapi-anthropic/claude-haiku-4-5" },
          "maxPerTurn": { "type": "number", "default": 3 },
          "skipSessionPatterns": {
            "type": "array",
            "items": { "type": "string" },
            "default": [":cron:", ":subagent:"]
          }
        }
      }
    }
  }
}
```

## OpenClaw Config Integration

```json
{
  "plugins": {
    "allow": ["openclaw-memory-hooks"],
    "load": {
      "paths": ["/home/ricky/git/openclaw-memory-hooks"]
    },
    "entries": {
      "openclaw-memory-hooks": {
        "enabled": true,
        "config": {
          "recall": {
            "enabled": true,
            "maxResults": 3,
            "timeoutMs": 2000
          },
          "capture": {
            "enabled": true,
            "mode": "hybrid",
            "llmModel": "newapi-anthropic/claude-haiku-4-5"
          }
        }
      }
    }
  }
}
```

## Project Structure

```
/home/ricky/git/openclaw-memory-hooks/
├── src/
│   ├── index.ts              # Plugin entry: register hooks
│   ├── recall-hook.ts        # before_prompt_build implementation
│   ├── capture-hook.ts       # agent_end implementation
│   ├── capture-rules.ts      # Rule-based extraction patterns
│   ├── capture-llm.ts        # LLM-based extraction
│   ├── memory-io.ts          # Read/write memory files
│   ├── text-utils.ts         # Message text extraction, query cleanup
│   ├── config.ts             # Plugin config resolution
│   └── types.ts              # TypeScript interfaces
├── tests/
│   ├── recall-hook.test.ts
│   ├── capture-hook.test.ts
│   ├── capture-rules.test.ts
│   ├── capture-llm.test.ts
│   └── text-utils.test.ts
├── package.json
├── tsconfig.json
├── openclaw.plugin.json
└── vitest.config.ts
```

## Key Technical Challenges

### 1. Accessing memory-core search API from a plugin

The plugin needs to call memory-core's search function. Options:
- **Option A**: Use the same Symbol.for pattern as poll.ts uses for agent-cron cross-plugin communication
- **Option B**: Shell out to `openclaw memory search` CLI
- **Option C**: Import the memory search manager from the plugin registry via globalThis

Recommended: Option A (Symbol.for pattern). Check how memory-lancedb exposes its API, or use the memory search manager that openclaw core already initializes.

### 2. Calling LLM from a plugin (for capture)

The capture hook needs to make a direct LLM API call. Options:
- **Option A**: Use the provider config to construct a direct HTTP call to the API endpoint
- **Option B**: Use openclaw's internal model resolution + API call infrastructure
- **Option C**: Use a simple fetch to the configured baseUrl with the API key

Recommended: Option C for simplicity. The plugin reads `models.providers.newapi-anthropic` config, constructs a simple chat completion request, and calls it directly. No need for the full agent loop.

### 3. Determining which agent's memory to search

The hook receives `agentId` and `workspaceDir`. Memory-core indexes files per-agent under `~/.openclaw/memory/<agentId>.sqlite`. The plugin should pass these to the search API so it queries the correct agent's index.

## Testing Strategy

Unit tests with vitest:
- **text-utils**: Message extraction from various prompt formats (QQ group context, direct message, metadata blocks)
- **capture-rules**: Pattern matching against known conversation examples
- **recall-hook**: Mock memory search, verify injection format and safeguards
- **capture-hook**: Mock file writes, verify deduplication and rate limiting
- **capture-llm**: Mock LLM API, verify prompt format and JSON parsing

## Performance Budget

| Component | Latency | Cost per message |
|---|---|---|
| Recall (embedding + search) | 300-500ms | ~$0.0001 |
| Capture rules | <10ms | free |
| Capture LLM (haiku) | 500-1000ms async | ~$0.001 |
| Total added to response time | 300-500ms | ~$0.0001 |

Note: Only recall adds to response latency. Capture is async and does not affect the user-facing response time.

## Rollout Plan

1. Build and test the plugin
2. Deploy with `capture.mode = "rules"` first (safe, free)
3. Monitor for a few days, check daily notes being generated
4. Enable `capture.mode = "hybrid"` (adds LLM extraction)
5. Monitor cost and quality
6. Adjust config (maxResults, minScore, skipPatterns) based on real usage
