import { describe, expect, it, vi } from "vitest";
import {
  applyWritePlan,
  DigestConfigError,
  digestNotePath,
  normalizeFolder,
  planDigestWrite,
  renderDigestBody,
} from "../src/core/digest";
import type { DistilledDigest, SourceNoteRef } from "../src/core/types";

const digest: DistilledDigest = {
  summary: "A focused week on the plugin.",
  themes: [
    {
      title: "Work",
      facts: ["Shipped the login page."],
      todos: ["Send the budget to Ana."],
      insights: ["Small PRs merge faster."],
    },
  ],
};

const window = { start: "2026-12-03", end: "2026-12-09" };
const sources: SourceNoteRef[] = [
  { path: "Daily/2026-12-07.md", date: "2026-12-07" },
  { path: "Daily/2026-12-09.md", date: "2026-12-09" },
];
const generatedAt = new Date("2026-12-09T05:00:00.000Z");

describe("normalizeFolder", () => {
  it("cleans slashes and whitespace", () => {
    expect(normalizeFolder("  /Daily//Notes/  ")).toBe("Daily/Notes");
    expect(normalizeFolder("Distilled")).toBe("Distilled");
  });

  it("rejects empty folders and traversal", () => {
    expect(() => normalizeFolder("   ")).toThrow(DigestConfigError);
    expect(() => normalizeFolder("Daily/../Secret")).toThrow(DigestConfigError);
  });
});

describe("digestNotePath", () => {
  it("builds a dated digest path", () => {
    expect(digestNotePath("Distilled", "2026-12-09")).toBe(
      "Distilled/2026-12-09-digest.md",
    );
    expect(digestNotePath("/Distilled/", "2026-12-09")).toBe(
      "Distilled/2026-12-09-digest.md",
    );
  });

  it("rejects a bad date", () => {
    expect(() => digestNotePath("Distilled", "09-12-2026")).toThrow(DigestConfigError);
  });
});

describe("renderDigestBody", () => {
  it("renders themes, buckets and source wikilinks", () => {
    const body = renderDigestBody({ digest, date: "2026-12-09", window, sources });
    expect(body).toContain("# Daily notes digest · 2026-12-09");
    expect(body).toContain("A focused week on the plugin.");
    expect(body).toContain("## Work");
    expect(body).toContain("### Key facts & progress");
    expect(body).toContain("- Shipped the login page.");
    expect(body).toContain("### Todos & unfulfilled promises");
    expect(body).toContain("- Send the budget to Ana.");
    expect(body).toContain("### Reusable insights");
    expect(body).toContain("## Sources");
    expect(body).toContain("- [[Daily/2026-12-07]]");
    expect(body).toContain("- [[Daily/2026-12-09]]");
  });

  it("skips empty buckets", () => {
    const body = renderDigestBody({
      digest: { summary: "", themes: [{ title: "T", facts: [], todos: [], insights: [] }] },
      date: "2026-12-09",
      window,
      sources,
    });
    expect(body).not.toContain("### Key facts");
    expect(body).not.toContain("### Todos");
  });
});

describe("planDigestWrite", () => {
  const base = {
    date: "2026-12-09",
    outputFolder: "Distilled",
    dailyNotesFolder: "Daily",
    digest,
    window,
    sources,
    generatedAt,
  };

  it("creates a full note with frontmatter when no digest exists", () => {
    const plan = planDigestWrite({ ...base, existing: false });
    expect(plan.mode).toBe("create");
    expect(plan.path).toBe("Distilled/2026-12-09-digest.md");
    expect(plan.content).toContain("type: journal-distiller-digest");
    expect(plan.content).toContain("window_start: 2026-12-03");
    expect(plan.content).toContain("generated: 2026-12-09T05:00:00.000Z");
    expect(plan.content).toContain('  - "[[Daily/2026-12-07]]"');
    expect(plan.content).toContain("## Work");
  });

  it("appends a separated section when the digest already exists", () => {
    const plan = planDigestWrite({ ...base, existing: true });
    expect(plan.mode).toBe("append");
    expect(plan.content.startsWith("\n---\n")).toBe(true);
    expect(plan.content).toContain("journal-distiller: appended 2026-12-09T05:00:00.000Z");
    expect(plan.content).toContain("## Work");
    expect(plan.content).not.toContain("type: journal-distiller-digest");
  });

  it("refuses to use the daily notes folder as the output folder", () => {
    expect(() =>
      planDigestWrite({ ...base, existing: false, outputFolder: "daily" }),
    ).toThrow(/must be different/);
  });

  it("refuses to overwrite a source note", () => {
    expect(() =>
      planDigestWrite({
        ...base,
        existing: true,
        sources: [{ path: "Distilled/2026-12-09-digest.md", date: "2026-12-09" }],
      }),
    ).toThrow(/source notes/);
  });
});

describe("applyWritePlan", () => {
  it("writes on create and appends on append", async () => {
    const writer = {
      exists: vi.fn().mockResolvedValue(false),
      write: vi.fn().mockResolvedValue(undefined),
      append: vi.fn().mockResolvedValue(undefined),
    };

    await applyWritePlan(writer, { path: "a.md", mode: "create", content: "A" });
    expect(writer.write).toHaveBeenCalledWith("a.md", "A");
    expect(writer.append).not.toHaveBeenCalled();

    await applyWritePlan(writer, { path: "a.md", mode: "append", content: "B" });
    expect(writer.append).toHaveBeenCalledWith("a.md", "B");
  });
});
