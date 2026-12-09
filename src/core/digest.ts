import { isValidIsoDate } from "./dates";
import { noteWikilink } from "./links";
import { DistilledDigest, SourceNoteRef } from "./types";

export class DigestConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DigestConfigError";
  }
}

export interface Writer {
  exists(path: string): Promise<boolean>;
  write(path: string, data: string): Promise<void>;
  append(path: string, data: string): Promise<void>;
}

export interface WritePlan {
  path: string;
  mode: "create" | "append";
  content: string;
}

export interface WritePlanInput {
  existing: boolean;
  date: string;
  outputFolder: string;
  dailyNotesFolder: string;
  digest: DistilledDigest;
  window: { start: string; end: string };
  sources: SourceNoteRef[];
  generatedAt: Date;
}

/** Normalize a vault folder path, rejecting traversal and empty names. */
export function normalizeFolder(folder: string): string {
  const cleaned = (folder ?? "").trim().replace(/\\/g, "/");
  const segments = cleaned
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((segment) => segment !== "" && segment !== ".");
  if (!segments.length) {
    throw new DigestConfigError("A folder name is required.");
  }
  if (segments.some((segment) => segment === "..")) {
    throw new DigestConfigError(`Folder "${folder}" may not contain "..".`);
  }
  return segments.join("/");
}

export function digestNotePath(outputFolder: string, date: string): string {
  if (!isValidIsoDate(date)) {
    throw new DigestConfigError(`Invalid digest date: ${date}`);
  }
  return `${normalizeFolder(outputFolder)}/${date}-digest.md`;
}

function pushList(lines: string[], heading: string, items: string[]): void {
  if (!items.length) return;
  lines.push(`### ${heading}`, "");
  for (const item of items) lines.push(`- ${item}`);
  lines.push("");
}

/** Render the digest body (everything after the frontmatter). */
export function renderDigestBody(input: {
  digest: DistilledDigest;
  date: string;
  window: { start: string; end: string };
  sources: SourceNoteRef[];
}): string {
  const lines: string[] = [];
  lines.push(`# Daily notes digest · ${input.date}`, "");
  lines.push(
    `> ${input.sources.length} note(s) from ${input.window.start} → ${input.window.end}.`,
    "",
  );

  const summary = input.digest.summary.trim();
  if (summary) lines.push(summary, "");

  for (const theme of input.digest.themes) {
    lines.push(`## ${theme.title}`, "");
    pushList(lines, "Key facts & progress", theme.facts);
    pushList(lines, "Todos & unfulfilled promises", theme.todos);
    pushList(lines, "Reusable insights", theme.insights);
  }

  if (input.sources.length) {
    lines.push("## Sources", "");
    for (const source of input.sources) lines.push(`- ${noteWikilink(source.path)}`);
    lines.push("");
  }

  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

function renderFrontmatter(input: WritePlanInput): string {
  const lines = [
    "---",
    "type: journal-distiller-digest",
    `date: ${input.date}`,
    `window_start: ${input.window.start}`,
    `window_end: ${input.window.end}`,
    `generated: ${input.generatedAt.toISOString()}`,
  ];
  if (input.sources.length) {
    lines.push("sources:");
    for (const source of input.sources) lines.push(`  - "${noteWikilink(source.path)}"`);
  }
  lines.push("---");
  return lines.join("\n");
}

/**
 * Decide exactly what to write and where. Only ever targets
 * `<outputFolder>/<date>-digest.md`; refuses to overlap the daily notes
 * folder or a source note, so original notes can never be modified.
 */
export function planDigestWrite(input: WritePlanInput): WritePlan {
  const path = digestNotePath(input.outputFolder, input.date);
  const daily = normalizeFolder(input.dailyNotesFolder).toLowerCase();
  const output = normalizeFolder(input.outputFolder).toLowerCase();
  if (daily === output) {
    throw new DigestConfigError(
      "Output folder must be different from the daily notes folder so source notes are never touched.",
    );
  }
  if (input.sources.some((source) => source.path === path)) {
    throw new DigestConfigError(`Refusing to write ${path}: it is one of the source notes.`);
  }

  const body = renderDigestBody({
    digest: input.digest,
    date: input.date,
    window: input.window,
    sources: input.sources,
  });

  if (input.existing) {
    return {
      path,
      mode: "append",
      content: `\n---\n\n<!-- journal-distiller: appended ${input.generatedAt.toISOString()} -->\n\n${body}`,
    };
  }

  return {
    path,
    mode: "create",
    content: `${renderFrontmatter(input)}\n\n${body}`,
  };
}

export async function applyWritePlan(writer: Writer, plan: WritePlan): Promise<void> {
  if (plan.mode === "append") {
    await writer.append(plan.path, plan.content);
  } else {
    await writer.write(plan.path, plan.content);
  }
}
