import { describe, expect, it } from "vitest";
import {
  buildMessages,
  DEFAULT_PROMPT_TEMPLATE,
  SYSTEM_PROMPT,
} from "../src/core/prompt";
import type { SourceNote } from "../src/core/types";

const notes: SourceNote[] = [
  {
    path: "Daily/2026-12-07.md",
    basename: "2026-12-07",
    content: "Shipped the login page. TODO: write release notes.",
  },
  {
    path: "Daily/2026-12-08.md",
    basename: "2026-12-08",
    content: "Call with Ana - promised to send the budget by Friday.",
  },
];

describe("buildMessages", () => {
  it("returns a system message and one user message", () => {
    const messages = buildMessages({ notes, today: "2026-12-09", lookbackDays: 7 });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: SYSTEM_PROMPT });
    expect(messages[1].role).toBe("user");
  });

  it("embeds every note with a wikilink back to it", () => {
    const [, user] = buildMessages({ notes, today: "2026-12-09", lookbackDays: 7 });
    expect(user.content).toContain("[[Daily/2026-12-07]]");
    expect(user.content).toContain("Shipped the login page.");
    expect(user.content).toContain("[[Daily/2026-12-08]]");
    expect(user.content).toContain("promised to send the budget");
  });

  it("fills the template placeholders", () => {
    const template =
      "Date: {{today}} | days: {{lookback_days}} | count: {{note_count}}\n{{notes}}";
    const [, user] = buildMessages({
      notes,
      today: "2026-12-09",
      lookbackDays: 7,
      template,
    });
    expect(user.content).toContain("Date: 2026-12-09");
    expect(user.content).toContain("days: 7");
    expect(user.content).toContain("count: 2");
    expect(user.content).not.toContain("{{");
  });

  it("appends the notes when the template has no {{notes}} placeholder", () => {
    const [, user] = buildMessages({
      notes,
      today: "2026-12-09",
      lookbackDays: 7,
      template: "Only summarize, today is {{today}}.",
    });
    expect(user.content).toContain("Only summarize, today is 2026-12-09.");
    expect(user.content).toContain("## Notes");
    expect(user.content).toContain("[[Daily/2026-12-08]]");
  });

  it("uses the default template when none is given", () => {
    const [, user] = buildMessages({ notes, today: "2026-12-09", lookbackDays: 7 });
    expect(user.content).toContain("2026-12-09");
    expect(user.content.startsWith(DEFAULT_PROMPT_TEMPLATE.split("{{")[0].trim())).toBe(true);
  });

  it("marks empty notes instead of dropping them", () => {
    const [, user] = buildMessages({
      notes: [{ path: "Daily/2026-12-09.md", basename: "2026-12-09", content: "   " }],
      today: "2026-12-09",
      lookbackDays: 7,
    });
    expect(user.content).toContain("(empty note)");
  });

  it("refuses to build a prompt without notes or template", () => {
    expect(() =>
      buildMessages({ notes: [], today: "2026-12-09", lookbackDays: 7 }),
    ).toThrow(/without notes/);
    expect(() =>
      buildMessages({
        notes,
        today: "2026-12-09",
        lookbackDays: 7,
        template: "   ",
      }),
    ).toThrow(/template is empty/);
  });
});
