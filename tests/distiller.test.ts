import { describe, expect, it, vi } from "vitest";
import type { Writer } from "../src/core/digest";
import {
  NoDailyNotesError,
  runDistillation,
  selectDailyNotes,
} from "../src/core/distiller";
import type { SourceNote } from "../src/core/types";

const settings = {
  dailyNotesFolder: "Daily",
  outputFolder: "Distilled",
  lookbackDays: 7,
  promptTemplate: "Distill {{note_count}} notes ending {{today}}.\n{{notes}}",
};

function note(date: string, folder = "Daily"): SourceNote {
  return {
    path: `${folder}/${date}.md`,
    basename: date,
    content: `Journal entry for ${date}.`,
  };
}

function makeWriter(existing = false) {
  const writes: Array<{ path: string; data: string }> = [];
  const appends: Array<{ path: string; data: string }> = [];
  const writer: Writer = {
    exists: vi.fn().mockResolvedValue(existing),
    write: vi.fn(async (path: string, data: string) => {
      writes.push({ path, data });
    }),
    append: vi.fn(async (path: string, data: string) => {
      appends.push({ path, data });
    }),
  };
  return { writer, writes, appends };
}

const structuredReply = JSON.stringify({
  summary: "A good week.",
  themes: [
    {
      title: "Work",
      facts: ["Shipped the login page."],
      todos: ["Write the release notes."],
      insights: ["Small PRs merge faster."],
    },
  ],
});

describe("selectDailyNotes", () => {
  const notes = [
    note("2026-12-09"),
    note("2026-12-03"),
    note("2026-12-02"),
    note("2026-12-10"),
    note("2026-12-07", "Journal"),
    { ...note("2026-12-08"), path: "Distilled/2026-12-08-digest.md" },
    { path: "Daily/scratch.md", basename: "scratch", content: "" },
  ];

  it("keeps only dated notes in the folder and window, sorted by date", () => {
    const selected = selectDailyNotes(notes, {
      dailyNotesFolder: "Daily",
      outputFolder: "Distilled",
      lookbackDays: 7,
      today: "2026-12-09",
    });
    expect(selected.map((entry) => entry.path)).toEqual([
      "Daily/2026-12-03.md",
      "Daily/2026-12-09.md",
    ]);
  });

  it("never selects digests from the output folder", () => {
    const selected = selectDailyNotes(notes, {
      dailyNotesFolder: "",
      outputFolder: "Distilled",
      lookbackDays: 7,
      today: "2026-12-09",
    });
    expect(selected.some((entry) => entry.path.startsWith("Distilled/"))).toBe(false);
  });
});

describe("runDistillation", () => {
  it("writes exactly one dated digest and never touches source notes", async () => {
    const notes = [note("2026-12-03"), note("2026-12-09"), note("2026-11-01")];
    const { writer, writes, appends } = makeWriter(false);
    const generate = vi.fn().mockResolvedValue(structuredReply);

    const result = await runDistillation({
      notes,
      today: "2026-12-09",
      settings,
      generate,
      writer,
      now: new Date("2026-12-09T05:00:00.000Z"),
    });

    expect(result).toMatchObject({
      path: "Distilled/2026-12-09-digest.md",
      mode: "create",
      themeCount: 1,
      factCount: 1,
      todoCount: 1,
      insightCount: 1,
      usedNotes: 2,
      usedFallback: false,
    });

    expect(writes).toHaveLength(1);
    expect(appends).toHaveLength(0);
    expect(writes[0].path).toBe("Distilled/2026-12-09-digest.md");
    const sourcePaths = notes.map((entry) => entry.path);
    for (const write of writes) {
      expect(sourcePaths).not.toContain(write.path);
    }
  });

  it("links back to every source note", async () => {
    const { writer, writes } = makeWriter(false);
    await runDistillation({
      notes: [note("2026-12-07"), note("2026-12-09")],
      today: "2026-12-09",
      settings,
      generate: vi.fn().mockResolvedValue(structuredReply),
      writer,
    });
    expect(writes[0].data).toContain("[[Daily/2026-12-07]]");
    expect(writes[0].data).toContain("[[Daily/2026-12-09]]");
  });

  it("appends when today's digest already exists", async () => {
    const { writer, writes, appends } = makeWriter(true);
    const result = await runDistillation({
      notes: [note("2026-12-09")],
      today: "2026-12-09",
      settings,
      generate: vi.fn().mockResolvedValue(structuredReply),
      writer,
    });
    expect(result.mode).toBe("append");
    expect(writes).toHaveLength(0);
    expect(appends).toHaveLength(1);
    expect(appends[0].path).toBe("Distilled/2026-12-09-digest.md");
  });

  it("saves the raw reply when the model returns unstructured text", async () => {
    const { writer, writes } = makeWriter(false);
    const result = await runDistillation({
      notes: [note("2026-12-09")],
      today: "2026-12-09",
      settings,
      generate: vi.fn().mockResolvedValue("Here is what I found:\n- slept well"),
      writer,
    });
    expect(result.usedFallback).toBe(true);
    expect(result.themeCount).toBe(1);
    expect(writes[0].data).toContain("Model output (not structured)");
    expect(writes[0].data).toContain("slept well");
  });

  it("fails cleanly when there is nothing to distill", async () => {
    const { writer, writes } = makeWriter(false);
    await expect(
      runDistillation({
        notes: [note("2026-01-01")],
        today: "2026-12-09",
        settings,
        generate: vi.fn(),
        writer,
      }),
    ).rejects.toBeInstanceOf(NoDailyNotesError);
    expect(writes).toHaveLength(0);
  });

  it("sends a prompt that names the window and includes the notes", async () => {
    const { writer } = makeWriter(false);
    const generate = vi.fn().mockResolvedValue(structuredReply);
    await runDistillation({
      notes: [note("2026-12-07"), note("2026-12-09")],
      today: "2026-12-09",
      settings,
      generate,
      writer,
    });
    const messages = generate.mock.calls[0][0];
    expect(messages[1].content).toContain("Distill 2 notes ending 2026-12-09.");
    expect(messages[1].content).toContain("Journal entry for 2026-12-07.");
  });
});
