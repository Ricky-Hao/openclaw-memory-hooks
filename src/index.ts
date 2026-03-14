// ── OpenClaw Memory Hooks Plugin Entry Point ────────────────────────
//
// Registers two lifecycle hooks:
// 1. before_prompt_build — auto-recall relevant memories
// 2. agent_end — auto-capture memorable facts
//

import type { OpenClawPluginApi } from "openclaw/plugin-sdk";

import { resolvePluginConfig } from "./config.js";
import { handleRecallHook } from "./recall-hook.js";
import { handleCaptureHook } from "./capture-hook.js";

// ── Hook event/context types (mirrored from openclaw internals) ─────
// These types are defined in openclaw's plugins/types.ts but not
// re-exported from the public plugin-sdk. We define minimal versions here.

interface PluginHookBeforePromptBuildEvent {
  prompt: string;
  messages: unknown[];
}

interface PluginHookBeforePromptBuildResult {
  systemPrompt?: string;
  prependContext?: string;
  prependSystemContext?: string;
  appendSystemContext?: string;
}

interface PluginHookAgentContext {
  agentId?: string;
  sessionKey?: string;
  sessionId?: string;
  workspaceDir?: string;
  messageProvider?: string;
  trigger?: string;
  channelId?: string;
}

interface PluginHookAgentEndEvent {
  messages: unknown[];
  success: boolean;
  error?: string;
  durationMs?: number;
}

// ── Plugin definition ───────────────────────────────────────────────

const plugin = {
  id: "openclaw-memory-hooks",
  name: "OpenClaw Memory Hooks",
  description: "Automatic memory recall and capture hooks for OpenClaw agents",
  version: "0.1.0",

  register(api: OpenClawPluginApi) {
    const pluginCfg = resolvePluginConfig(api.pluginConfig);
    const logger = api.logger;

    logger?.info?.(
      `[memory-hooks] registering — recall=${pluginCfg.recall.enabled}, capture=${pluginCfg.capture.enabled} (mode=${pluginCfg.capture.mode})`,
    );

    // ── Hook: before_prompt_build (Recall) ──────────────────────────

    api.on(
      "before_prompt_build",
      async (
        event: PluginHookBeforePromptBuildEvent,
        ctx: PluginHookAgentContext,
      ): Promise<PluginHookBeforePromptBuildResult | void> => {
        try {
          return await handleRecallHook({
            prompt: event.prompt,
            sessionKey: ctx.sessionKey,
            agentId: ctx.agentId,
            config: api.config as unknown as Record<string, unknown>,
            recallConfig: pluginCfg.recall,
            trigger: ctx.trigger,
          });
        } catch (err) {
          logger.error(`[memory-hooks] recall error: ${err}`);
          return;
        }
      },
    );

    // ── Hook: agent_end (Capture) ───────────────────────────────────

    api.on(
      "agent_end",
      async (
        event: PluginHookAgentEndEvent,
        ctx: PluginHookAgentContext,
      ): Promise<void> => {
        // Fire-and-forget: don't await, just kick off the capture
        handleCaptureHook({
          messages: event.messages as unknown[],
          sessionKey: ctx.sessionKey,
          workspaceDir: ctx.workspaceDir,
          captureConfig: pluginCfg.capture,
          config: api.config as unknown as Record<string, unknown>,
          success: event.success,
          logger: logger as { info: (msg: string) => void; error: (msg: string) => void },
        }).catch((err) => {
          logger.error(`[memory-hooks] capture error: ${err}`);
        });
      },
    );
  },
};

export default plugin;
