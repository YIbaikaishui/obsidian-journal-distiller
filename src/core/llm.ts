import { ChatMessage } from "./types";

export class LlmError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "LlmError";
    this.status = status;
  }
}

export interface HttpResult {
  status: number;
  text: string;
}

export interface HttpRequest {
  headers: Record<string, string>;
  body: string;
}

/** Injected transport: Obsidian's requestUrl in the app, a mock in tests. */
export type HttpPost = (url: string, request: HttpRequest) => Promise<HttpResult>;

export function previewText(value: string, max = 300): string {
  const flat = (value ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/**
 * Build the chat-completions URL from an OpenAI-compatible base URL.
 * "https://api.openai.com/v1" -> ".../v1/chat/completions".
 */
export function normalizeChatUrl(baseUrl: string): string {
  const trimmed = (baseUrl ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new LlmError("API base URL is not configured.");
  }
  if (/\/chat\/completions$/.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

export interface ChatRequestInput {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
}

export function buildChatRequestBody(input: ChatRequestInput): string {
  const model = (input.model ?? "").trim();
  if (!model) {
    throw new LlmError("Model name is not configured.");
  }
  if (!input.messages.length) {
    throw new LlmError("Cannot send a request without messages.");
  }
  return JSON.stringify({
    model,
    messages: input.messages,
    temperature: input.temperature ?? 0.2,
  });
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const text = (part as Record<string, unknown>)["text"];
          if (typeof text === "string") return text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

/** Pull the assistant text out of an OpenAI-compatible response body. */
export function parseChatResponseBody(text: string): string {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LlmError(`Model endpoint returned a non-JSON response: ${previewText(text)}`);
  }

  const root = json as Record<string, unknown> | null;
  const error = root?.["error"];
  if (error) {
    const message =
      typeof error === "string"
        ? error
        : previewText(String((error as Record<string, unknown>)["message"] ?? ""));
    throw new LlmError(`Model endpoint returned an error: ${message || "unknown error"}`);
  }

  const choices = root?.["choices"];
  const first = Array.isArray(choices) ? (choices[0] as Record<string, unknown> | undefined) : undefined;
  const message = first?.["message"] as Record<string, unknown> | undefined;
  const content = contentToText(message?.["content"]);

  if (!content.trim()) {
    throw new LlmError("Model response contained no text content.");
  }
  return content;
}

export interface CompletionInput {
  post: HttpPost;
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
}

/**
 * Call an OpenAI-compatible /chat/completions endpoint and return the
 * assistant text. The API key is optional: when it is empty no Authorization
 * header is sent, so unauthenticated local gateways work. A non-empty key is
 * only ever placed in the Authorization header; it is never logged or
 * included in thrown errors.
 */
export async function requestCompletion(input: CompletionInput): Promise<string> {
  const apiKey = (input.apiKey ?? "").trim();

  const url = normalizeChatUrl(input.baseUrl);
  const body = buildChatRequestBody({
    model: input.model,
    messages: input.messages,
    temperature: input.temperature,
  });

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  let result: HttpResult;
  try {
    result = await input.post(url, {
      headers,
      body,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new LlmError(`Could not reach the model endpoint: ${previewText(reason)}`);
  }

  if (result.status < 200 || result.status >= 300) {
    throw new LlmError(
      `Model request failed (HTTP ${result.status}): ${previewText(result.text)}`,
      result.status,
    );
  }

  return parseChatResponseBody(result.text);
}
