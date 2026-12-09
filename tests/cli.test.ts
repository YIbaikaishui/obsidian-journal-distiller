import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCliArgs,
  CliError,
  loadChildProcess,
  messagesToPrompt,
  requestCliCompletion,
} from "../src/core/cli";
import type { CliChildProcess, CliSpawn, CliSpawnOptions } from "../src/core/cli";
import type { ChatMessage } from "../src/core/types";

type Listener = (...args: unknown[]) => void;

/** A child process double: records stdin, emits stdout/stderr/events on demand. */
function makeProcess() {
  const events = new Map<string, Listener[]>();
  const writes: string[] = [];
  const stdoutListeners: Listener[] = [];
  const stderrListeners: Listener[] = [];
  const stdinEnd = vi.fn();

  const child: CliChildProcess = {
    stdin: {
      write: (chunk: string) => {
        writes.push(chunk);
        return true;
      },
      end: stdinEnd,
      on: vi.fn(),
    },
    stdout: {
      on: (_event: string, listener: Listener) => {
        stdoutListeners.push(listener);
        return undefined;
      },
    },
    stderr: {
      on: (_event: string, listener: Listener) => {
        stderrListeners.push(listener);
        return undefined;
      },
    },
    on: (event: string, listener: Listener) => {
      const list = events.get(event) ?? [];
      list.push(listener);
      events.set(event, list);
      return undefined;
    },
    kill: vi.fn(),
  };

  return {
    child,
    writes,
    stdinEnd,
    emitStdout: (chunk: string) => stdoutListeners.forEach((listener) => listener(chunk)),
    emitStderr: (chunk: string) => stderrListeners.forEach((listener) => listener(chunk)),
    emit: (event: string, ...args: unknown[]) =>
      (events.get(event) ?? []).forEach((listener) => listener(...args)),
  };
}

function spawnOf(child: CliChildProcess) {
  return vi.fn((_command: string, _args: string[], _options?: CliSpawnOptions) => child);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("loadChildProcess", () => {
  it("requires child_process through the desktop require", () => {
    const spawn = vi.fn();
    const requireFn = vi.fn((name: string) => (name === "child_process" ? { spawn } : {}));

    const module = loadChildProcess(requireFn);

    expect(requireFn).toHaveBeenCalledTimes(1);
    expect(requireFn).toHaveBeenCalledWith("child_process");
    expect(module.spawn).toBe(spawn);
  });

  it("fails clearly without require (mobile or non-desktop)", () => {
    expect(() => loadChildProcess(undefined)).toThrow(CliError);
    expect(() => loadChildProcess(undefined)).toThrow(/桌面版/);
    expect(() => loadChildProcess(null)).toThrow(/child_process/);
  });

  it("fails clearly when the module has no spawn", () => {
    expect(() => loadChildProcess(() => ({}))).toThrow(/缺少 spawn/);
    expect(() => loadChildProcess(() => null)).toThrow(/child_process/);
  });

  it("wraps a require that throws", () => {
    expect(() =>
      loadChildProcess(() => {
        throw new Error("require blocked");
      }),
    ).toThrow(/无法加载 child_process.*require blocked/);
  });
});

describe("buildCliArgs", () => {
  it("uses claude -p and leaves the model to the CLI when empty", () => {
    expect(buildCliArgs()).toEqual(["-p"]);
    expect(buildCliArgs("   ")).toEqual(["-p"]);
  });

  it("forwards an explicit model as --model", () => {
    expect(buildCliArgs(" claude-sonnet-5-5 ")).toEqual([
      "-p",
      "--model",
      "claude-sonnet-5-5",
    ]);
  });
});

describe("messagesToPrompt", () => {
  it("joins the system and user messages into one prompt", () => {
    const messages: ChatMessage[] = [
      { role: "system", content: "be brief" },
      { role: "user", content: "  hello  " },
    ];
    expect(messagesToPrompt(messages)).toBe("be brief\n\nhello");
  });

  it("rejects an empty prompt", () => {
    expect(() => messagesToPrompt([{ role: "user", content: "  " }])).toThrow(CliError);
    expect(() => messagesToPrompt([])).toThrow(/提示词/);
  });
});

describe("requestCliCompletion", () => {
  it("spawns claude -p, writes the prompt to stdin and resolves stdout", async () => {
    const proc = makeProcess();
    const spawn = spawnOf(proc.child);

    const promise = requestCliCompletion({ spawn, prompt: "  summarize these notes  " });

    expect(spawn).toHaveBeenCalledTimes(1);
    const [command, args, options] = spawn.mock.calls[0];
    expect(command).toBe("claude");
    expect(args).toEqual(["-p"]);
    expect(options?.stdio).toEqual(["pipe", "pipe", "pipe"]);

    expect(proc.writes).toEqual(["summarize these notes"]);
    expect(proc.stdinEnd).toHaveBeenCalledTimes(1);

    proc.emitStdout('  {"themes":[{"title":"Work"}]}\n');
    proc.emit("close", 0, null);

    await expect(promise).resolves.toBe('{"themes":[{"title":"Work"}]}');
  });

  it("passes an optional model to the CLI", async () => {
    const proc = makeProcess();
    const spawn = spawnOf(proc.child);

    const promise = requestCliCompletion({
      spawn,
      prompt: "hello",
      model: "claude-sonnet-5-5",
    });

    expect(spawn.mock.calls[0][1]).toEqual(["-p", "--model", "claude-sonnet-5-5"]);

    proc.emitStdout("ok");
    proc.emit("close", 0, null);
    await expect(promise).resolves.toBe("ok");
  });

  it("rejects before spawning when the prompt is empty", async () => {
    const spawn = vi.fn() as unknown as CliSpawn;

    await expect(requestCliCompletion({ spawn, prompt: "   " })).rejects.toThrow(
      /提示词为空/,
    );
    expect(spawn).not.toHaveBeenCalled();
  });

  it("surfaces spawn errors with guidance", async () => {
    const proc = makeProcess();
    const spawn = spawnOf(proc.child);

    const promise = requestCliCompletion({ spawn, prompt: "hello" });
    proc.emit("error", new Error("spawn claude ENOENT"));

    await expect(promise).rejects.toThrow(/启动失败.*ENOENT/);
    await expect(promise).rejects.toThrow(/claude -p/);
  });

  it("reports a non-zero exit with the stderr preview", async () => {
    const proc = makeProcess();
    const spawn = spawnOf(proc.child);

    const promise = requestCliCompletion({ spawn, prompt: "hello" });
    proc.emitStderr("Error: not logged in\n");
    proc.emit("close", 1, null);

    await expect(promise).rejects.toThrow(/退出码 1/);
    await expect(promise).rejects.toThrow(/not logged in/);
  });

  it("rejects an empty stdout", async () => {
    const proc = makeProcess();
    const spawn = spawnOf(proc.child);

    const promise = requestCliCompletion({ spawn, prompt: "hello" });
    proc.emit("close", 0, null);

    await expect(promise).rejects.toThrow(/没有返回任何文本/);
  });

  it("wraps a synchronous spawn failure", async () => {
    const spawn = vi.fn(() => {
      throw new Error("ENOENT");
    }) as unknown as CliSpawn;

    await expect(requestCliCompletion({ spawn, prompt: "hello" })).rejects.toThrow(
      /无法启动本地模型命令 claude.*ENOENT/,
    );
  });

  it("rejects when stdin is unavailable", async () => {
    const proc = makeProcess();
    const child: CliChildProcess = { ...proc.child, stdin: null };
    const spawn = spawnOf(child);

    await expect(requestCliCompletion({ spawn, prompt: "hello" })).rejects.toThrow(
      /stdin 不可用/,
    );
  });

  it("terminates the process and rejects on timeout", async () => {
    vi.useFakeTimers();
    const proc = makeProcess();
    const spawn = spawnOf(proc.child);

    const promise = requestCliCompletion({ spawn, prompt: "hello", timeoutMs: 2_000 });
    const assertion = expect(promise).rejects.toThrow(/2 秒内没有返回结果/);

    vi.advanceTimersByTime(2_000);
    await assertion;
    expect(proc.child.kill).toHaveBeenCalledTimes(1);
  });

  it("ignores a late close after a settled timeout", async () => {
    vi.useFakeTimers();
    const proc = makeProcess();
    const spawn = spawnOf(proc.child);

    const promise = requestCliCompletion({ spawn, prompt: "hello", timeoutMs: 1_000 });
    const assertion = expect(promise).rejects.toThrow(/1 秒内/);

    vi.advanceTimersByTime(1_000);
    proc.emit("close", 0, null);

    await assertion;
  });
});
