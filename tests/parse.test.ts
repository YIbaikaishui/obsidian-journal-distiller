import { describe, expect, it } from "vitest";
import {
  DistillationParseError,
  parseDistillationResponse,
  parseOrFallback,
  stripCodeFences,
} from "../src/core/parse";

describe("parseDistillationResponse", () => {
  it("parses a strict JSON reply", () => {
    const raw = JSON.stringify({
      summary: "A steady week.",
      themes: [
        {
          title: "Work",
          facts: ["Shipped the login page on 12-07."],
          todos: ["Write release notes."],
          insights: ["Small PRs merge faster."],
        },
      ],
    });
    const digest = parseDistillationResponse(raw);
    expect(digest.summary).toBe("A steady week.");
    expect(digest.themes).toHaveLength(1);
    expect(digest.themes[0]).toEqual({
      title: "Work",
      facts: ["Shipped the login page on 12-07."],
      todos: ["Write release notes."],
      insights: ["Small PRs merge faster."],
    });
  });

  it("parses a fenced ```json reply", () => {
    const raw = [
      "```json",
      '{"themes":[{"title":"Health","facts":["Ran 5k."],"todos":[],"insights":[]}]}',
      "```",
    ].join("\n");
    const digest = parseDistillationResponse(raw);
    expect(digest.themes[0].title).toBe("Health");
    expect(digest.themes[0].facts).toEqual(["Ran 5k."]);
  });

  it("finds the JSON object inside surrounding prose", () => {
    const raw =
      'Here is the digest you asked for:\n{"themes":[{"title":"X","facts":["y"]}]}\nHope it helps!';
    const digest = parseDistillationResponse(raw);
    expect(digest.themes[0].facts).toEqual(["y"]);
  });

  it("accepts alternate key names and bullet strings", () => {
    const raw = JSON.stringify({
      overview: "Busy week.",
      groups: [
        {
          name: "Admin",
          keyFacts: "- Renewed the lease\n- Paid the invoice",
          actionItems: ["Book dentist"],
          lessons: ["Batch errands"],
        },
      ],
    });
    const digest = parseDistillationResponse(raw);
    expect(digest.summary).toBe("Busy week.");
    expect(digest.themes[0].title).toBe("Admin");
    expect(digest.themes[0].facts).toEqual(["Renewed the lease", "Paid the invoice"]);
    expect(digest.themes[0].todos).toEqual(["Book dentist"]);
    expect(digest.themes[0].insights).toEqual(["Batch errands"]);
  });

  it("accepts a top-level array of themes", () => {
    const raw = JSON.stringify([
      { title: "A", facts: ["one"] },
      { title: "B", facts: ["two"] },
    ]);
    const digest = parseDistillationResponse(raw);
    expect(digest.themes.map((theme) => theme.title)).toEqual(["A", "B"]);
  });

  it("accepts a flat digest without a themes array", () => {
    const raw = JSON.stringify({ facts: ["only fact"], todos: ["only todo"] });
    const digest = parseDistillationResponse(raw);
    expect(digest.themes).toHaveLength(1);
    expect(digest.themes[0].facts).toEqual(["only fact"]);
    expect(digest.themes[0].todos).toEqual(["only todo"]);
  });

  it("drops themes with no content", () => {
    const raw = JSON.stringify({
      themes: [
        { title: "Empty", facts: [], todos: [], insights: [] },
        { title: "Kept", facts: ["x"] },
      ],
    });
    const digest = parseDistillationResponse(raw);
    expect(digest.themes.map((theme) => theme.title)).toEqual(["Kept"]);
  });

  it("throws a typed error for broken JSON", () => {
    expect(() => parseDistillationResponse("{not json")).toThrow(DistillationParseError);
    expect(() => parseDistillationResponse("")).toThrow(DistillationParseError);
    expect(() => parseDistillationResponse('{"themes":[]}')).toThrow(
      /no usable themes/,
    );
  });
});

describe("parseOrFallback", () => {
  it("keeps structured replies as-is", () => {
    const raw = JSON.stringify({ themes: [{ title: "T", facts: ["f"] }] });
    expect(parseOrFallback(raw).themes[0].title).toBe("T");
  });

  it("keeps unstructured text instead of losing it", () => {
    const digest = parseOrFallback("Here are my notes:\n- slept well\n- shipped the app");
    expect(digest.themes).toHaveLength(1);
    expect(digest.themes[0].title).toContain("not structured");
    expect(digest.themes[0].facts).toEqual([
      "Here are my notes:",
      "slept well",
      "shipped the app",
    ]);
  });
});

describe("stripCodeFences", () => {
  it("removes a fence and a BOM", () => {
    expect(stripCodeFences("﻿```json\n{}\n```")).toBe("{}");
  });

  it("leaves plain text alone", () => {
    expect(stripCodeFences("  plain  ")).toBe("plain");
  });
});
