import { parseNoteDate, windowFor } from "./dates";
import {
  applyWritePlan,
  digestNotePath,
  planDigestWrite,
  Writer,
  WritePlan,
} from "./digest";
import { parseOrFallback, parseDistillationResponse } from "./parse";
import { buildMessages } from "./prompt";
import { ChatMessage, SourceNote, SourceNoteRef } from "./types";

export interface DistillSettings {
  dailyNotesFolder: string;
  outputFolder: string;
  lookbackDays: number;
  promptTemplate: string;
}

export interface NoteMeta {
  path: string;
  basename: string;
}

export interface SelectInput {
  dailyNotesFolder: string;
  outputFolder: string;
  lookbackDays: number;
  today: string;
}

export class NoDailyNotesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoDailyNotesError";
  }
}

function folderPrefix(folder: string): string {
  return (folder ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
}

function isInFolder(path: string, prefix: string): boolean {
  if (!prefix) return false;
  const lower = path.toLowerCase();
  return lower === prefix || lower.startsWith(`${prefix}/`);
}

/**
 * Pick the Markdown daily notes inside the configured folder that fall in the
 * inclusive lookback window. Files in the output folder are always skipped so
 * a digest can never be distilled into the next one.
 */
export function selectDailyNotes<T extends NoteMeta>(
  notes: T[],
  options: SelectInput,
): T[] {
  const window = windowFor(options.today, options.lookbackDays);
  const dailyPrefix = folderPrefix(options.dailyNotesFolder);
  const outputPrefix = folderPrefix(options.outputFolder);

  const selected: Array<{ note: T; date: string }> = [];
  for (const note of notes) {
    if (!/\.md$/i.test(note.path)) continue;
    if (dailyPrefix && !isInFolder(note.path, dailyPrefix)) continue;
    if (outputPrefix && isInFolder(note.path, outputPrefix)) continue;
    const date = parseNoteDate(note.basename);
    if (!date) continue;
    if (date < window.start || date > window.end) continue;
    selected.push({ note, date });
  }

  selected.sort(
    (a, b) => a.date.localeCompare(b.date) || a.note.path.localeCompare(b.note.path),
  );
  return selected.map((entry) => entry.note);
}

export interface RunDistillationInput {
  notes: SourceNote[];
  today: string;
  settings: DistillSettings;
  generate: (messages: ChatMessage[]) => Promise<string>;
  writer: Writer;
  now?: Date;
}

export interface DistillationResult {
  path: string;
  mode: WritePlan["mode"];
  themeCount: number;
  factCount: number;
  todoCount: number;
  insightCount: number;
  usedNotes: number;
  usedFallback: boolean;
}

/**
 * End-to-end distillation: select notes, prompt the model, parse the reply,
 * and write one dated digest. The only write target is the digest path.
 */
export async function runDistillation(
  input: RunDistillationInput,
): Promise<DistillationResult> {
  const { settings, today, writer } = input;

  const selected = selectDailyNotes(input.notes, {
    dailyNotesFolder: settings.dailyNotesFolder,
    outputFolder: settings.outputFolder,
    lookbackDays: settings.lookbackDays,
    today,
  });

  if (!selected.length) {
    throw new NoDailyNotesError(
      `No daily notes found in "${settings.dailyNotesFolder}" for the last ${settings.lookbackDays} day(s).`,
    );
  }

  const messages = buildMessages({
    notes: selected,
    today,
    lookbackDays: settings.lookbackDays,
    template: settings.promptTemplate,
  });

  const raw = await input.generate(messages);

  let digest;
  let usedFallback = false;
  try {
    digest = parseDistillationResponse(raw);
  } catch {
    digest = parseOrFallback(raw);
    usedFallback = true;
  }

  const window = windowFor(today, settings.lookbackDays);
  const sources: SourceNoteRef[] = selected.map((note) => ({
    path: note.path,
    date: parseNoteDate(note.basename) ?? today,
  }));

  const targetPath = digestNotePath(settings.outputFolder, today);
  const existing = await writer.exists(targetPath);

  const plan = planDigestWrite({
    existing,
    date: today,
    outputFolder: settings.outputFolder,
    dailyNotesFolder: settings.dailyNotesFolder,
    digest,
    window,
    sources,
    generatedAt: input.now ?? new Date(),
  });

  await applyWritePlan(writer, plan);

  const counts = digest.themes.reduce(
    (acc, theme) => {
      acc.facts += theme.facts.length;
      acc.todos += theme.todos.length;
      acc.insights += theme.insights.length;
      return acc;
    },
    { facts: 0, todos: 0, insights: 0 },
  );

  return {
    path: plan.path,
    mode: plan.mode,
    themeCount: digest.themes.length,
    factCount: counts.facts,
    todoCount: counts.todos,
    insightCount: counts.insights,
    usedNotes: selected.length,
    usedFallback,
  };
}
