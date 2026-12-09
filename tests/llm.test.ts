import { describe, expect, it, vi } from "vitest";
import {
  buildChatRequestBody,
  LlmError,
  normalizeChatUrl,
  parseChatResponseBody,
  requestCompletion,
} from "../src/core/llm";
import type { ChatMessage } from "../src/core/types";

const messages: ChatMessage[] = [
  { role: "system", content: "be brief" },
  { role: "user", content: "hello" },
];

describe("normalizeChatUrl", () => {
  it("appends /chat/completions", () => {
    expect(normalizeChatUrl("https://api.openai.com/v1")).toBe(
      "https://api.openai.com/v1/chat/completions",
    );
    expect(normalizeChatUrl("https://api.openai.com/v1/")).toBe(
      "https://api.openai.com/v1/chat/completions",
    );
  });

  it("keeps a URL that already points at completions", () => {
    expect(normalizeChatUrl("http://localhost:1234/v1/chat/completions")).toBe(
      "http://localhost:1234/v1/chat/completions",
    );
  });

  it("rejects an empty base URL", () => {
    expect(() => normalizeChatUrl("  ")).toThrow(LlmError);
  });
});

describe("buildChatRequestBody", () => {
  it("serializes model, messages and temperature", () => {
    const body = JSON.parse(
      buildChatRequestBody({ model: "test-model", messages, temperature: 0.4 }),
    );
    expect(body.model).toBe("test-model");
    expect(body.messages).toEqual(messages);
    expect(body.temperature).toBe(0.4);
  });

  it("defaults temperature and rejects a missing model", () => {
    const body = JSON.parse(buildChatRequestBody({ model: "m", messages }));
    expect(body.temperature).toBe(0.2);
    expect(() => buildChatRequestBody({ model: "", messages })).toThrow(/Model name/);
  });
});

describe("parseChatResponseBody", () => {
  it("reads string content", () => {
    const text = JSON.stringify({
      choices: [{ message: { role: "assistant", content: "result" } }],
    });
    expect(parseChatResponseBody(text)).toBe("result");
  });

  it("joins array content parts", () => {
    const text = JSON.stringify({
      choices: [{ message: { content: [{ type: "text", text: "a" }, { text: "b" }] } }],
    });
    expect(parseChatResponseBody(text)).toBe("ab");
  });

  it("surfaces provider errors", () => {
    const text = JSON.stringify({ error: { message: "invalid api key" } });
    expect(() => parseChatResponseBody(text)).toThrow(/invalid api key/);
  });

  it("rejects non-JSON and empty content", () => {
    expect(() => parseChatResponseBody("<html>oops</html>")).toThrow(/non-JSON/);
    expect(() =>
      parseChatResponseBody(JSON.stringify({ choices: [{ message: { content: "  " } }] })),
    ).toThrow(/no text content/);
  });
});

describe("requestCompletion", () => {
  it("posts to the completions URL with a bearer token", async () => {
    const post = vi.fn().mockResolvedValue({
      status: 200,
      text: JSON.stringify({ choices: [{ message: { content: "hello back" } }] }),
    });

    const result = await requestCompletion({
      post,
      baseUrl: "https://api.example.com/v1/",
      apiKey: "unit-test-key",
      model: "m",
      messages,
    });

    expect(result).toBe("hello back");
    expect(post).toHaveBeenCalledTimes(1);
    const [url, request] = post.mock.calls[0];
    expect(url).toBe("https://api.example.com/v1/chat/completions");
    expect(request.headers.Authorization).toBe("Bearer unit-test-key");
    expect(JSON.parse(request.body).model).toBe("m");
  });

  it("posts without an Authorization header when the key is empty", async () => {
    const post = vi.fn().mockResolvedValue({
      status: 200,
      text: JSON.stringify({ choices: [{ message: { content: "local ok" } }] }),
    });

    const result = await requestCompletion({
      post,
      baseUrl: "http://127.0.0.1:3425/v1",
      apiKey: "   ",
      model: "m",
      messages,
    });

    expect(result).toBe("local ok");
    expect(post).toHaveBeenCalledTimes(1);
    const [url, request] = post.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:3425/v1/chat/completions");
    expect(request.headers).toEqual({ "Content-Type": "application/json" });
    expect(request.headers.Authorization).toBeUndefined();
  });

  it("reports HTTP failures without leaking the key", async () => {
    const post = vi.fn().mockResolvedValue({ status: 401, text: '{"error":"nope"}' });
    const failure = await requestCompletion({
      post,
      baseUrl: "https://x/v1",
      apiKey: "unit-test-key-2",
      model: "m",
      messages,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(LlmError);
    expect((failure as LlmError).status).toBe(401);
    expect((failure as Error).message).toContain("HTTP 401");
    expect((failure as Error).message).not.toContain("unit-test-key");
  });

  it("wraps network failures", async () => {
    const post = vi.fn().mockRejectedValue(new Error("connection refused"));
    await expect(
      requestCompletion({ post, baseUrl: "https://x/v1", apiKey: "k", model: "m", messages }),
    ).rejects.toThrow(/Could not reach the model endpoint/);
  });
});
