/** Where the model is reached from: an HTTP endpoint or the local claude CLI. */
export type BackendKind = "http" | "cli";

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/** A daily note as read from the vault. */
export interface SourceNote {
  path: string;
  basename: string;
  content: string;
}

export interface DistilledTheme {
  title: string;
  facts: string[];
  todos: string[];
  insights: string[];
}

export interface DistilledDigest {
  summary: string;
  themes: DistilledTheme[];
}

export interface SourceNoteRef {
  path: string;
  date: string;
}
