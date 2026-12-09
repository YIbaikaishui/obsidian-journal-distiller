import { normalizeFolder } from "./digest";
import type { BackendKind } from "./types";

export interface PreflightSettings {
  backend: BackendKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  dailyNotesFolder: string;
  outputFolder: string;
  lookbackDays: number;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Check the settings before any work starts and return a user-facing problem
 * message, or null when the run can proceed.
 *
 * HTTP mode needs a base URL and a model but no API key: an empty key means
 * the request goes out without an Authorization header, which is exactly what
 * an unauthenticated local gateway wants. CLI mode needs neither URL nor key.
 */
export function preflightMessage(settings: PreflightSettings): string | null {
  const backend: BackendKind = settings.backend === "cli" ? "cli" : "http";

  if (backend === "http") {
    if (!(settings.baseUrl ?? "").trim()) return "请在设置中填写 API 地址。";
    if (!(settings.model ?? "").trim()) return "请在设置中填写模型名称。";
  }

  if (!Number.isInteger(settings.lookbackDays) || settings.lookbackDays < 1) {
    return "回看天数必须是正整数。";
  }

  try {
    const daily = normalizeFolder(settings.dailyNotesFolder);
    const output = normalizeFolder(settings.outputFolder);
    if (daily.toLowerCase() === output.toLowerCase()) {
      return "输出文件夹必须与日记文件夹不同。";
    }
  } catch (error) {
    return errorMessage(error);
  }

  return null;
}
