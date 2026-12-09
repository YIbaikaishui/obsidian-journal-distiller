import type { ChatMessage } from "./types";
import { previewText } from "./llm";

/**
 * Local-model backend: run the Claude Code CLI (`claude -p`) on the desktop,
 * feed the prompt through stdin and use the plain-text stdout as the model
 * reply. The plugin never handles credentials here; the CLI owns its own
 * login. Everything network-facing lives in this module behind an injectable
 * spawn so it can be unit-tested without a real process.
 */

export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

export interface CliChildStream {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface CliStdin {
  write(chunk: string): unknown;
  end(): unknown;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

/** The subset of a Node child process this module relies on. */
export interface CliChildProcess {
  stdin: CliStdin | null;
  stdout: CliChildStream | null;
  stderr: CliChildStream | null;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  kill?(): unknown;
}

export interface CliSpawnOptions {
  env?: Record<string, string>;
  cwd?: string;
  stdio?: Array<"pipe" | "ignore" | "inherit">;
}

export type CliSpawn = (
  command: string,
  args: string[],
  options?: CliSpawnOptions,
) => CliChildProcess;

export interface ChildProcessModule {
  spawn: CliSpawn;
}

export type RequireFn = (moduleName: string) => unknown;

export const DEFAULT_CLI_COMMAND = "claude";
export const DEFAULT_CLI_TIMEOUT_MS = 300_000;

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Reach `child_process` through the desktop renderer's `require`. On mobile,
 * or when the module cannot be loaded, throw a clear CliError instead of
 * crashing the plugin.
 */
export function loadChildProcess(requireFn: RequireFn | undefined | null): ChildProcessModule {
  if (typeof requireFn !== "function") {
    throw new CliError("本地模型后端只能在桌面版 Obsidian 中使用，无法访问 child_process。");
  }

  let loaded: unknown;
  try {
    loaded = requireFn("child_process");
  } catch (error) {
    throw new CliError(`无法加载 child_process：${describe(error)}`);
  }

  const spawn = (loaded as { spawn?: unknown } | null | undefined)?.spawn;
  if (typeof spawn !== "function") {
    throw new CliError("child_process 模块不可用（缺少 spawn）。");
  }
  return { spawn: spawn as CliSpawn };
}

/**
 * `claude -p` with the prompt on stdin. An optional model name is forwarded as
 * `--model`; an empty one leaves the CLI on its own default model.
 */
export function buildCliArgs(model?: string): string[] {
  const args = ["-p"];
  const trimmed = (model ?? "").trim();
  if (trimmed) args.push("--model", trimmed);
  return args;
}

/** Flatten the chat messages into the single prompt the CLI accepts. */
export function messagesToPrompt(messages: ChatMessage[]): string {
  const parts = messages
    .map((message) => (message?.content ?? "").trim())
    .filter((part) => part.length > 0);
  if (!parts.length) {
    throw new CliError("没有可发送给本地模型的提示词。");
  }
  return parts.join("\n\n");
}

export interface CliCompletionInput {
  spawn: CliSpawn;
  prompt: string;
  model?: string;
  command?: string;
  timeoutMs?: number;
  env?: Record<string, string>;
  cwd?: string;
}

/**
 * Spawn `claude -p`, write the prompt to stdin, collect stdout and resolve
 * with the trimmed text. Every failure mode (spawn error, missing binary,
 * non-zero exit, empty output, timeout) rejects with a CliError carrying a
 * human-readable reason.
 */
export function requestCliCompletion(input: CliCompletionInput): Promise<string> {
  const prompt = (input.prompt ?? "").trim();
  if (!prompt) {
    return Promise.reject(new CliError("本地模型的提示词为空。"));
  }

  const command = (input.command ?? "").trim() || DEFAULT_CLI_COMMAND;
  const args = buildCliArgs(input.model);
  const timeoutMs = input.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;

  let child: CliChildProcess;
  try {
    child = input.spawn(command, args, {
      env: input.env,
      cwd: input.cwd,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (error) {
    return Promise.reject(
      new CliError(`无法启动本地模型命令 ${command}：${describe(error)}`),
    );
  }

  return new Promise<string>((resolve, reject) => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (error: CliError | null, value?: string): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (error) reject(error);
      else resolve(value ?? "");
    };

    const collect = (sink: string[]) => (chunk: unknown) => {
      sink.push(typeof chunk === "string" ? chunk : String(chunk));
    };

    child.stdout?.on("data", collect(stdout));
    child.stderr?.on("data", collect(stderr));

    child.on("error", (error) => {
      finish(
        new CliError(
          `本地模型命令 ${command} 启动失败：${previewText(describe(error))}。请确认已安装 Claude Code，且终端里能运行 claude -p。`,
        ),
      );
    });

    child.on("close", (code, signal) => {
      if (code === 0) {
        const text = stdout.join("").trim();
        if (!text) {
          finish(new CliError("本地模型没有返回任何文本，请检查 claude CLI 是否已登录。"));
          return;
        }
        finish(null, text);
        return;
      }
      const exit =
        typeof code === "number"
          ? `退出码 ${code}`
          : typeof signal === "string" && signal
            ? `信号 ${signal}`
            : "未知状态";
      const detail = previewText(stderr.join("").trim());
      finish(
        new CliError(`本地模型命令 ${command} 执行失败（${exit}）${detail ? `：${detail}` : "。"}`),
      );
    });

    if (!child.stdin) {
      finish(new CliError("无法向本地模型进程写入提示词（stdin 不可用）。"));
      return;
    }

    child.stdin.on?.("error", () => {
      // stdin errors (for example EPIPE) are surfaced by the error/close events.
    });
    try {
      child.stdin.write(prompt);
      child.stdin.end();
    } catch (error) {
      finish(new CliError(`无法向本地模型进程写入提示词：${describe(error)}`));
      return;
    }

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          child.kill?.();
        } catch {
          // The process may already be gone; the timeout result stands either way.
        }
        finish(
          new CliError(`本地模型在 ${Math.round(timeoutMs / 1000)} 秒内没有返回结果，已终止。`),
        );
      }, timeoutMs);
    }
  });
}
