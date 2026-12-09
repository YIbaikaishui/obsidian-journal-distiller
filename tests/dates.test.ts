import { describe, expect, it } from "vitest";
import {
  addDays,
  dayDiff,
  isWithinLookback,
  isValidIsoDate,
  parseNoteDate,
  toIsoDate,
  windowFor,
} from "../src/core/dates";

describe("parseNoteDate", () => {
  it("reads a plain ISO date", () => {
    expect(parseNoteDate("2026-12-09")).toBe("2026-12-09");
  });

  it("reads a date with a weekday suffix", () => {
    expect(parseNoteDate("2026-12-09 Wednesday")).toBe("2026-12-09");
  });

  it("reads a date embedded in a longer name", () => {
    expect(parseNoteDate("notes-2026-01-31-evening")).toBe("2026-01-31");
  });

  it("returns null when there is no date", () => {
    expect(parseNoteDate("scratch")).toBeNull();
    expect(parseNoteDate("daily thoughts")).toBeNull();
  });

  it("rejects impossible calendar dates", () => {
    expect(parseNoteDate("2026-02-31")).toBeNull();
    expect(parseNoteDate("2026-13-01")).toBeNull();
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
  });
});

describe("date math", () => {
  it("adds and subtracts days across month boundaries", () => {
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });

  it("computes whole-day differences", () => {
    expect(dayDiff("2026-12-01", "2026-12-09")).toBe(8);
    expect(dayDiff("2026-12-09", "2026-12-01")).toBe(-8);
    expect(dayDiff("2026-12-09", "2026-12-09")).toBe(0);
  });

  it("builds an inclusive window ending today", () => {
    expect(windowFor("2026-12-09", 7)).toEqual({
      start: "2026-12-03",
      end: "2026-12-09",
    });
    expect(windowFor("2026-12-09", 1)).toEqual({
      start: "2026-12-09",
      end: "2026-12-09",
    });
  });

  it("rejects a non-positive lookback", () => {
    expect(() => windowFor("2026-12-09", 0)).toThrow();
    expect(() => windowFor("2026-12-09", 2.5)).toThrow();
  });

  it("filters dates to the lookback window", () => {
    expect(isWithinLookback("2026-12-09", "2026-12-09", 7)).toBe(true);
    expect(isWithinLookback("2026-12-03", "2026-12-09", 7)).toBe(true);
    expect(isWithinLookback("2026-12-02", "2026-12-09", 7)).toBe(false);
    expect(isWithinLookback("2026-12-10", "2026-12-09", 7)).toBe(false);
  });

  it("formats a Date in local time", () => {
    expect(toIsoDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
