// ── Tests: memory-io ────────────────────────────────────────────────

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  appendToDailyNote,
  readMemoryFile,
  readTodayDailyNote,
  deduplicateMemories,
} from "../src/memory-io.js";

describe("deduplicateMemories", () => {
  it("removes exact duplicates", () => {
    const existing = "用户喜欢吃火锅\n用户名叫小明";
    const result = deduplicateMemories(
      ["用户喜欢吃火锅", "新的事实"],
      existing,
    );
    expect(result).toEqual(["新的事实"]);
  });

  it("is case-insensitive", () => {
    const existing = "Hello World";
    const result = deduplicateMemories(["hello world", "something new"], existing);
    expect(result).toEqual(["something new"]);
  });

  it("filters out very short strings", () => {
    const result = deduplicateMemories(["a", "ab", "abc", "valid text"], "");
    expect(result).toEqual(["valid text"]);
  });

  it("returns all when nothing matches", () => {
    const result = deduplicateMemories(["fact1", "fact2"], "unrelated content");
    expect(result).toEqual(["fact1", "fact2"]);
  });

  it("handles empty existing content", () => {
    const result = deduplicateMemories(["fact1", "fact2"], "");
    expect(result).toEqual(["fact1", "fact2"]);
  });
});

describe("appendToDailyNote", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "memory-hooks-test-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("creates memory dir and writes daily note", async () => {
    await appendToDailyNote({
      workspaceDir: tmpDir,
      memories: ["fact one", "fact two"],
    });

    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const dateStr = `${y}-${m}-${d}`;

    const content = await readFile(join(tmpDir, "memory", `${dateStr}.md`), "utf-8");
    expect(content).toContain("auto-captured");
    expect(content).toContain("- fact one");
    expect(content).toContain("- fact two");
  });

  it("appends to existing daily note", async () => {
    const memDir = join(tmpDir, "memory");
    await mkdir(memDir, { recursive: true });

    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const dateStr = `${y}-${m}-${d}`;

    await writeFile(join(memDir, `${dateStr}.md`), "## 10:00 — existing\n- old fact\n");

    await appendToDailyNote({
      workspaceDir: tmpDir,
      memories: ["new fact"],
    });

    const content = await readFile(join(memDir, `${dateStr}.md`), "utf-8");
    expect(content).toContain("- old fact");
    expect(content).toContain("- new fact");
  });

  it("does nothing for empty memories", async () => {
    await appendToDailyNote({
      workspaceDir: tmpDir,
      memories: [],
    });

    // memory dir should not be created
    const { existsSync } = await import("node:fs");
    expect(existsSync(join(tmpDir, "memory"))).toBe(false);
  });

  it("does nothing for empty workspaceDir", async () => {
    // Should not throw
    await appendToDailyNote({
      workspaceDir: "",
      memories: ["test"],
    });
  });
});

describe("readMemoryFile", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "memory-hooks-test-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("returns content when MEMORY.md exists", async () => {
    await writeFile(join(tmpDir, "MEMORY.md"), "some memory content");
    const content = await readMemoryFile(tmpDir);
    expect(content).toBe("some memory content");
  });

  it("returns empty when MEMORY.md does not exist", async () => {
    const content = await readMemoryFile(tmpDir);
    expect(content).toBe("");
  });

  it("returns empty for empty workspaceDir", async () => {
    const content = await readMemoryFile("");
    expect(content).toBe("");
  });
});

describe("readTodayDailyNote", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "memory-hooks-test-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("returns content when today's note exists", async () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const dateStr = `${y}-${m}-${d}`;

    const memDir = join(tmpDir, "memory");
    await mkdir(memDir, { recursive: true });
    await writeFile(join(memDir, `${dateStr}.md`), "today's notes");

    const content = await readTodayDailyNote(tmpDir);
    expect(content).toBe("today's notes");
  });

  it("returns empty when today's note does not exist", async () => {
    const content = await readTodayDailyNote(tmpDir);
    expect(content).toBe("");
  });
});
