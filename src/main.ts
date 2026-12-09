import { Notice, Plugin, Vault, normalizePath, requestUrl } from "obsidian";
import { normalizeFolder } from "./core/digest";
import type { Writer } from "./core/digest";
import { NoDailyNotesError, runDistillation, selectDailyNotes } from "./core/distiller";
import type { HttpPost } from "./core/llm";
import { requestCompletion } from "./core/llm";
import { toIsoDate } from "./core/dates";
import {
  DEFAULT_SETTINGS,
  JournalDistillerSettingTab,
} from "./settings";
import type { DistillerSettings } from "./settings";

function errorMessage(error: unknown): string {
  if (error instanceof NoDailyNotesError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

function preflightMessage(settings: DistillerSettings): string | null {
  if (!settings.baseUrl.trim()) return "set an API base URL in settings.";
  if (!settings.apiKey.trim()) return "set an API key in settings.";
  if (!settings.model.trim()) return "set a model name in settings.";
  if (!Number.isInteger(settings.lookbackDays) || settings.lookbackDays < 1) {
    return "lookback days must be a positive whole number.";
  }
  try {
    const daily = normalizeFolder(settings.dailyNotesFolder);
    const output = normalizeFolder(settings.outputFolder);
    if (daily.toLowerCase() === output.toLowerCase()) {
      return "the output folder must differ from the daily notes folder.";
    }
  } catch (error) {
    return errorMessage(error);
  }
  return null;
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
      new Notice("Journal Distiller is already running.");
      return;
    }

    const settings = this.settings;
    const problem = preflightMessage(settings);
    if (problem) {
      new Notice(`Journal Distiller: ${problem}`, 10_000);
      return;
    }

    this.running = true;
    const notice = new Notice("Journal Distiller: collecting daily notes…", 0);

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
          `Journal Distiller: no daily notes in "${settings.dailyNotesFolder}" for the last ${settings.lookbackDays} day(s).`,
          10_000,
        );
        return;
      }

      notice.setMessage(`Reading ${files.length} daily note(s)…`);
      const notes = [];
      for (const file of files) {
        notes.push({
          path: file.path,
          basename: file.basename,
          content: await this.app.vault.cachedRead(file),
        });
      }

      await ensureFolder(this.app.vault, settings.outputFolder);

      notice.setMessage(
        `Asking ${settings.model} to distill ${notes.length} note(s)…`,
      );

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

      const result = await runDistillation({
        notes,
        today,
        settings: {
          dailyNotesFolder: settings.dailyNotesFolder,
          outputFolder: settings.outputFolder,
          lookbackDays: settings.lookbackDays,
          promptTemplate: settings.promptTemplate,
        },
        generate: (messages) =>
          requestCompletion({
            post,
            baseUrl: settings.baseUrl,
            apiKey: settings.apiKey,
            model: settings.model,
            messages,
          }),
        writer: vaultWriter(this.app.vault),
      });

      notice.hide();
      const action = result.mode === "append" ? "Appended to" : "Saved";
      new Notice(
        `Journal Distiller: ${action} ${result.path} · ${result.themeCount} theme(s), ${result.todoCount} todo(s), ${result.insightCount} insight(s) from ${result.usedNotes} note(s).`,
        10_000,
      );
      if (result.usedFallback) {
        new Notice(
          "Journal Distiller: the model reply was not valid JSON, so its raw text was saved. Try a model with stronger JSON output.",
          10_000,
        );
      }
    } catch (error) {
      notice.hide();
      new Notice(`Journal Distiller failed: ${errorMessage(error)}`, 12_000);
      console.error("[journal-distiller] distillation failed", error);
    } finally {
      this.running = false;
    }
  }
}
