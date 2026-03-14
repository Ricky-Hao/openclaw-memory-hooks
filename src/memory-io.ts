// ── Memory I/O: read/write daily memory notes ──────────────────────

import { readFile, mkdir, appendFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Append memories to the daily note file: memory/YYYY-MM-DD.md
 */
export async function appendToDailyNote(params: {
  workspaceDir: string;
  memories: string[];
}): Promise<void> {
  const { workspaceDir, memories } = params;
  if (!workspaceDir || memories.length === 0) return;

  const now = new Date();
  const dateStr = formatDate(now);
  const timeStr = formatTime(now);

  const memoryDir = join(workspaceDir, "memory");
  await mkdir(memoryDir, { recursive: true });

  const filePath = join(memoryDir, `${dateStr}.md`);
  const section = `\n## ${timeStr} — auto-captured\n${memories.map((m) => `- ${m}`).join("\n")}\n`;

  await appendFile(filePath, section, "utf-8");
}

/**
 * Read MEMORY.md content for deduplication checks.
 */
export async function readMemoryFile(workspaceDir: string): Promise<string> {
  if (!workspaceDir) return "";
  try {
    return await readFile(join(workspaceDir, "MEMORY.md"), "utf-8");
  } catch {
    return "";
  }
}

/**
 * Read recent daily notes for dedup (today's file).
 */
export async function readTodayDailyNote(workspaceDir: string): Promise<string> {
  if (!workspaceDir) return "";
  const dateStr = formatDate(new Date());
  try {
    return await readFile(join(workspaceDir, "memory", `${dateStr}.md`), "utf-8");
  } catch {
    return "";
  }
}

/**
 * Deduplicate memories against existing content.
 */
export function deduplicateMemories(
  memories: string[],
  existingContent: string,
): string[] {
  const lowerExisting = existingContent.toLowerCase();
  return memories.filter((m) => {
    const normalized = m.toLowerCase().trim();
    if (normalized.length < 4) return false;
    return !lowerExisting.includes(normalized);
  });
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatTime(d: Date): string {
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  const s = String(d.getSeconds()).padStart(2, "0");
  return `${h}:${m}:${s}`;
}
