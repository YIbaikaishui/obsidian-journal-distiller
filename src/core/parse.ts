import { DistilledDigest, DistilledTheme } from "./types";

export class DistillationParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DistillationParseError";
  }
}

function preview(value: string, max = 160): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** Drop a surrounding ```json fence and a leading BOM. */
export function stripCodeFences(raw: string): string {
  let text = raw.replace(/^﻿/, "").trim();
  const fenced = /^```[a-zA-Z0-9_-]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(text);
  if (fenced) {
    text = fenced[1].trim();
  }
  return text;
}

function parseJsonLoosely(text: string): unknown {
  const candidates: string[] = [text];

  const objectStart = text.indexOf("{");
  const objectEnd = text.lastIndexOf("}");
  if (objectStart !== -1 && objectEnd > objectStart) {
    candidates.push(text.slice(objectStart, objectEnd + 1));
  }

  const arrayStart = text.indexOf("[");
  const arrayEnd = text.lastIndexOf("]");
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    candidates.push(text.slice(arrayStart, arrayEnd + 1));
  }

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch (error) {
      lastError = error;
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new DistillationParseError(
    `Model reply was not valid JSON (${reason}). Reply started with: ${preview(text)}`,
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickString(source: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function listFromValue(value: unknown): string[] {
  if (typeof value === "string") {
    return value
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-*+•]|\d+[.)])\s*/, "").trim())
      .filter((line) => line.length > 0);
  }
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) out.push(trimmed);
      continue;
    }
    const record = asRecord(item);
    if (!record) continue;
    const text = pickString(record, ["text", "content", "item", "title", "value", "summary"]);
    if (text) out.push(text);
  }
  return out;
}

function pickList(source: Record<string, unknown>, keys: string[]): string[] {
  for (const key of keys) {
    const items = listFromValue(source[key]);
    if (items.length) return items;
  }
  return [];
}

function normalizeTheme(value: unknown, index: number): DistilledTheme | null {
  const record = asRecord(value);
  if (!record) return null;
  const facts = pickList(record, ["facts", "keyFacts", "key_facts", "progress", "highlights"]);
  const todos = pickList(record, [
    "todos",
    "todo",
    "actionItems",
    "action_items",
    "promises",
    "unfulfilled",
  ]);
  const insights = pickList(record, [
    "insights",
    "reusableInsights",
    "reusable_insights",
    "lessons",
    "ideas",
  ]);
  const title =
    pickString(record, ["title", "theme", "name", "headline", "topic"]) || `Theme ${index + 1}`;
  if (!facts.length && !todos.length && !insights.length) return null;
  return { title, facts, todos, insights };
}

function normalizeDigest(parsed: unknown): DistilledDigest {
  if (!parsed || (typeof parsed !== "object" && !Array.isArray(parsed))) {
    throw new DistillationParseError("Model reply JSON was not an object or array.");
  }

  const root = asRecord(parsed);
  let rawThemes: unknown[] = [];
  let summary = "";

  if (Array.isArray(parsed)) {
    rawThemes = parsed;
  } else if (root) {
    summary = pickString(root, ["summary", "overview", "tldr"]);
    for (const key of ["themes", "sections", "groups", "topics"]) {
      if (Array.isArray(root[key])) {
        rawThemes = root[key] as unknown[];
        break;
      }
    }
    if (
      !rawThemes.length &&
      (root["facts"] !== undefined ||
        root["todos"] !== undefined ||
        root["insights"] !== undefined)
    ) {
      rawThemes = [root];
    }
  }

  const themes = rawThemes
    .map((theme, index) => normalizeTheme(theme, index))
    .filter((theme): theme is DistilledTheme => theme !== null);

  if (!themes.length) {
    throw new DistillationParseError(
      "Model reply JSON contained no usable themes (expected a \"themes\" array).",
    );
  }

  return { summary, themes };
}

/** Parse the model's structured reply into a digest. */
export function parseDistillationResponse(raw: string): DistilledDigest {
  if (!raw || !raw.trim()) {
    throw new DistillationParseError("Model reply was empty.");
  }
  const text = stripCodeFences(raw);
  return normalizeDigest(parseJsonLoosely(text));
}

/**
 * Parse strictly, but never lose the model's work: when the reply is not
 * valid structured JSON, keep its text as a single raw theme.
 */
export function parseOrFallback(raw: string): DistilledDigest {
  try {
    return parseDistillationResponse(raw);
  } catch {
    const text = stripCodeFences(raw ?? "");
    const facts = listFromValue(text);
    return {
      summary: "",
      themes: [
        {
          title: "Model output (not structured)",
          facts: facts.length ? facts : ["(empty model reply)"],
          todos: [],
          insights: [],
        },
      ],
    };
  }
}
