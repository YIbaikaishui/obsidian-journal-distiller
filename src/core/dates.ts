const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_IN_NAME = /(\d{4})-(\d{2})-(\d{2})/;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** True only for real calendar dates in YYYY-MM-DD form (rejects 2026-02-31). */
export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Pull the first YYYY-MM-DD date out of a note basename, e.g.
 * "2026-12-09" or "2026-12-09 Wednesday". Returns null when absent/invalid.
 */
export function parseNoteDate(basename: string): string | null {
  const match = DATE_IN_NAME.exec(basename);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidIsoDate(iso) ? iso : null;
}

/** Format a Date as a local-time YYYY-MM-DD string. */
export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function toUtcMidnight(iso: string): number {
  if (!isValidIsoDate(iso)) throw new Error(`Invalid date: ${iso}`);
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Whole days from `from` to `to` (negative when `from` is later). */
export function dayDiff(from: string, to: string): number {
  return Math.round((toUtcMidnight(to) - toUtcMidnight(from)) / 86_400_000);
}

export function addDays(iso: string, days: number): string {
  const date = new Date(toUtcMidnight(iso) + days * 86_400_000);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate(),
  )}`;
}

/**
 * Inclusive window of `lookbackDays` calendar days ending today.
 * lookbackDays = 7 gives today plus the previous 6 days.
 */
export function windowFor(today: string, lookbackDays: number): {
  start: string;
  end: string;
} {
  if (!Number.isInteger(lookbackDays) || lookbackDays < 1) {
    throw new Error(`lookbackDays must be a positive integer, got ${lookbackDays}`);
  }
  return { start: addDays(today, -(lookbackDays - 1)), end: today };
}

/** True when the date falls inside the inclusive window ending today. */
export function isWithinLookback(
  noteDate: string,
  today: string,
  lookbackDays: number,
): boolean {
  const { start, end } = windowFor(today, lookbackDays);
  return noteDate >= start && noteDate <= end;
}
