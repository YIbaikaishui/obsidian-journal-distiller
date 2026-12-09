import { Notice, Platform, Plugin, Vault, normalizePath, requestUrl } from "obsidian";
import { normalizeFolder } from "./core/digest";
import type { Writer } from "./core/digest";
import { NoDailyNotesError, runDistillation, selectDailyNotes } from "./core/distiller";
import type { HttpPost } from "./core/llm";
import { requestCompletion } from "./core/llm";
import { loadChildProcess, messagesToPrompt, requestCliCompletion } from "./core/cli";
import { preflightMessage } from "./core/preflight";
import { toIsoDate } from "./core/dates";
import type { ChatMessage } from "./core/types";
import {
  DEFAULT_SETTINGS,
  JournalDistillerSettingTab,
  normalizeBackend,
} from "./settings";
import type { DistillerSettings } from "./settings";

function errorMessage(error: unknown): string {
  if (error instanceof NoDailyNotesError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

interface DesktopWindow {
  require?: (moduleName: string) => unknown;
}

/** Electron exposes CommonJS `require` on the desktop renderer only. */
function desktopRequire(): ((moduleName: string) => unknown) | undefined {
  const req = (window as unknown as DesktopWindow).require;
  return typeof req === "function" ? req.bind(window) : undefined;
}

function vaultWriter(vault: Vault): Writer {
  return {
    exists: (path) => vault.adapter.exists(normalizePath(path)),
    write: (path, data) => vault.adapter.write(normalizePath(path), data),
    append: (path, data) => vault.adapter.append(normalizePath(path), data),
  };
}

async function ensureFolder(vault: Vault, folder: string): Promise<void> {
  const segments = normalizePath(folder.trim())
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== "");
  let current = "";
  for (const segment of segments) {
    current = current ? `${current}/${segment}` : segment;
    if (!(await vault.adapter.exists(current))) {
      await vault.createFolder(current);
    }
  }
}

export default class JournalDistillerPlugin extends Plugin {
  settings: DistillerSettings = { ...DEFAULT_SETTINGS };
  private running = false;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.addSettingTab(new JournalDistillerSettingTab(this.app, this));

    this.addRibbonIcon("sparkles", "Distill recent daily notes", () => {
      void this.distillRecentNotes();
    });

    this.addCommand({
      id: "distill-recent-daily-notes",
      name: "Distill recent daily notes",
      callback: () => {
        void this.distillRecentNotes();
      },
    });
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<DistillerSettings> | null;
    const merged = Object.assign({}, DEFAULT_SETTINGS, loaded ?? {});
    merged.backend = normalizeBackend(merged.backend);
    const days = Number(merged.lookbackDays);
    merged.lookbackDays =
      Number.isFinite(days) && days >= 1 && days <= 365
        ? Math.floor(days)
        : DEFAULT_SETTINGS.lookbackDays;
    this.settings = merged;
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async distillRecentNotes(): Promise<void> {
    if (this.running) {
      new Notice("Journal Distiller 正在运行，请稍候。");
      return;
    }

    const settings = this.settings;

    if (settings.backend === "cli" && !Platform.isDesktopApp) {
      new Notice(
        "本地模型后端只能在桌面版 Obsidian 中使用：请在桌面版运行，或把后端改回 HTTP 接口。",
        10_000,
      );
      return;
    }

    const problem = preflightMessage(settings);
    if (problem) {
      new Notice(`Journal Distiller：${problem}`, 10_000);
      return;
    }

    this.running = true;
    const notice = new Notice("Journal Distiller：正在收集日记…", 0);

    try {
      const today = toIsoDate(new Date());
      const files = selectDailyNotes(this.app.vault.getMarkdownFiles(), {
        dailyNotesFolder: settings.dailyNotesFolder,
        outputFolder: settings.outputFolder,
        lookbackDays: settings.lookbackDays,
        today,
      });

      if (!files.length) {
        notice.hide();
        new Notice(
          `Journal Distiller：在「${settings.dailyNotesFolder}」中没有找到最近 ${settings.lookbackDays} 天的日记。`,
          10_000,
        );
        return;
      }

      notice.setMessage(`正在读取 ${files.length} 篇日记…`);
      const notes = [];
      for (const file of files) {
        notes.push({
          path: file.path,
          basename: file.basename,
          content: await this.app.vault.cachedRead(file),
        });
      }

      await ensureFolder(this.app.vault, settings.outputFolder);

      let generate: (messages: ChatMessage[]) => Promise<string>;
      if (settings.backend === "cli") {
        notice.setMessage(`正在调用本地模型（claude CLI）蒸馏 ${notes.length} 篇日记…`);
        const spawn = loadChildProcess(desktopRequire()).spawn;
        generate = (messages) =>
          requestCliCompletion({
            spawn,
            prompt: messagesToPrompt(messages),
            model: settings.model,
          });
      } else {
        notice.setMessage(`正在请求 ${settings.model} 蒸馏 ${notes.length} 篇日记…`);
        const post: HttpPost = async (url, request) => {
          const response = await requestUrl({
            url,
            method: "POST",
            headers: request.headers,
            body: request.body,
            throw: false,
          });
          return { status: response.status, text: response.text };
        };
        generate = (messages) =>
          requestCompletion({
            post,
            baseUrl: settings.baseUrl,
            apiKey: settings.apiKey,
            model: settings.model,
            messages,
          });
      }

      const result = await runDistillation({
        notes,
        today,
        settings: {
          dailyNotesFolder: settings.dailyNotesFolder,
          outputFolder: settings.outputFolder,
          lookbackDays: settings.lookbackDays,
          promptTemplate: settings.promptTemplate,
        },
        generate,
        writer: vaultWriter(this.app.vault),
      });

      notice.hide();
      const action = result.mode === "append" ? "追加到" : "保存为";
      new Notice(
        `Journal Distiller：已${action} ${result.path} · ${result.themeCount} 个主题、${result.todoCount} 条待办、${result.insightCount} 条心得，来自 ${result.usedNotes} 篇日记。`,
        10_000,
      );
      if (result.usedFallback) {
        new Notice(
          "Journal Distiller：模型返回的不是有效 JSON，已按原文保存。建议换用 JSON 输出更稳定的模型。",
          10_000,
        );
      }
    } catch (error) {
      notice.hide();
      new Notice(`Journal Distiller 失败：${errorMessage(error)}`, 12_000);
      console.error("[journal-distiller] distillation failed", error);
    } finally {
      this.running = false;
    }
  }
}
