import { describe, expect, it } from "vitest";
import { preflightMessage } from "../src/core/preflight";
import type { PreflightSettings } from "../src/core/preflight";

const httpSettings: PreflightSettings = {
  backend: "http",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "sk-test",
  model: "gpt-4o-mini",
  dailyNotesFolder: "Daily",
  outputFolder: "Distilled",
  lookbackDays: 7,
};

describe("preflightMessage", () => {
  it("accepts HTTP with a key", () => {
    expect(preflightMessage(httpSettings)).toBeNull();
  });

  it("accepts an unauthenticated local gateway (empty API key)", () => {
    expect(
      preflightMessage({
        ...httpSettings,
        baseUrl: "http://127.0.0.1:3425/v1",
        apiKey: "",
      }),
    ).toBeNull();
  });

  it("still requires an HTTP base URL and model", () => {
    expect(preflightMessage({ ...httpSettings, baseUrl: "  " })).toMatch(/API 地址/);
    expect(preflightMessage({ ...httpSettings, model: " " })).toMatch(/模型/);
  });

  it("accepts CLI mode without URL, key or model", () => {
    expect(
      preflightMessage({
        ...httpSettings,
        backend: "cli",
        baseUrl: "",
        apiKey: "",
        model: "",
      }),
    ).toBeNull();
  });

  it("treats an unknown backend as HTTP", () => {
    expect(
      preflightMessage({
        ...httpSettings,
        backend: "other" as PreflightSettings["backend"],
        baseUrl: "",
      }),
    ).toMatch(/API 地址/);
  });

  it("rejects a bad lookback and identical folders", () => {
    expect(preflightMessage({ ...httpSettings, lookbackDays: 0 })).toMatch(/正整数/);
    expect(preflightMessage({ ...httpSettings, lookbackDays: 1.5 })).toMatch(/正整数/);
    expect(
      preflightMessage({ ...httpSettings, outputFolder: "daily" }),
    ).toMatch(/输出文件夹/);
  });

  it("rejects unsafe folder paths", () => {
    expect(preflightMessage({ ...httpSettings, outputFolder: "../escape" })).toMatch(/\.\./);
    expect(preflightMessage({ ...httpSettings, outputFolder: "  " })).toMatch(/folder name/);
  });
});
