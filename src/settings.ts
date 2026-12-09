import { App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_PROMPT_TEMPLATE } from "./core/prompt";
import type { BackendKind } from "./core/types";

export interface DistillerSettings {
  backend: BackendKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  dailyNotesFolder: string;
  outputFolder: string;
  lookbackDays: number;
  promptTemplate: string;
}

export const DEFAULT_SETTINGS: DistillerSettings = {
  backend: "http",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
  dailyNotesFolder: "Daily",
  outputFolder: "Distilled",
  lookbackDays: 7,
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
};

/** Coerce a stored value to a known backend; anything unexpected means HTTP. */
export function normalizeBackend(value: unknown): BackendKind {
  return value === "cli" ? "cli" : "http";
}

export interface SettingsHost extends Plugin {
  settings: DistillerSettings;
  saveSettings(): Promise<void>;
}

export class JournalDistillerSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly host: SettingsHost) {
    super(app, host);
  }

  display(): void {
    const { containerEl } = this;
    const settings = this.host.settings;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Journal Distiller · 日记蒸馏" });
    containerEl.createEl("p", {
      text: "把最近几天的日记提炼成一份按主题整理的摘要：关键事实、未完成的待办和可复用的心得。",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("后端")
      .setDesc(
        "选择调用模型的方式。HTTP 接口：任意 OpenAI 兼容服务，包含免鉴权的本机网关（如 http://127.0.0.1:3425/v1）。本地模型：调用桌面版已登录的 claude CLI，不经过网络请求，也不需要任何密钥。",
      )
      .addDropdown((dropdown) =>
        dropdown
          .addOption("http", "HTTP 接口（默认）")
          .addOption("cli", "本地模型（claude CLI）")
          .setValue(settings.backend)
          .onChange(async (value) => {
            const backend = normalizeBackend(value);
            if (backend === settings.backend) return;
            settings.backend = backend;
            if (backend === "cli" && settings.model === DEFAULT_SETTINGS.model) {
              settings.model = "";
            } else if (backend === "http" && !settings.model.trim()) {
              settings.model = DEFAULT_SETTINGS.model;
            }
            await this.host.saveSettings();
            this.display();
          }),
      );

    if (settings.backend === "http") {
      new Setting(containerEl)
        .setName("API 地址")
        .setDesc(
          "OpenAI 兼容接口地址，例如 https://api.openai.com/v1，会自动追加 /chat/completions。",
        )
        .addText((text) =>
          text
            .setPlaceholder("https://api.openai.com/v1")
            .setValue(settings.baseUrl)
            .onChange(async (value) => {
              settings.baseUrl = value.trim();
              await this.host.saveSettings();
            }),
        );

      new Setting(containerEl)
        .setName("API key")
        .setDesc(
          "仅作为 Bearer token 发送给上面的接口。本机网关可留空：留空时不发送 Authorization 头。密钥保存在本库的插件数据中，不会写入日志或错误信息。",
        )
        .addText((text) => {
          text.inputEl.type = "password";
          text.inputEl.autocomplete = "off";
          text
            .setPlaceholder("留空则不发送（本机网关可留空）")
            .setValue(settings.apiKey)
            .onChange(async (value) => {
              settings.apiKey = value.trim();
              await this.host.saveSettings();
            });
        });

      new Setting(containerEl)
        .setName("模型")
        .setDesc("传给 /chat/completions 的模型名称，例如 gpt-4o-mini。")
        .addText((text) =>
          text
            .setPlaceholder("gpt-4o-mini")
            .setValue(settings.model)
            .onChange(async (value) => {
              settings.model = value.trim();
              await this.host.saveSettings();
            }),
        );
    } else {
      new Setting(containerEl)
        .setName("模型（可选）")
        .setDesc(
          "留空则使用 claude CLI 自己的默认模型；填写后会作为 --model 参数传给 claude -p。可填例如 claude-sonnet-5-5。",
        )
        .addText((text) =>
          text
            .setPlaceholder("留空使用 CLI 默认模型")
            .setValue(settings.model)
            .onChange(async (value) => {
              settings.model = value.trim();
              await this.host.saveSettings();
            }),
        );

      containerEl.createEl("p", {
        text: "本地模型模式不需要 API 地址和 API key，也不会发起 HTTP 请求；请确认终端里可以直接运行 claude -p。",
        cls: "setting-item-description",
      });
    }

    new Setting(containerEl)
      .setName("日记文件夹")
      .setDesc(
        "存放按日期命名日记的文件夹（默认：Daily）。文件名需包含 YYYY-MM-DD，例如 2026-12-09 或 2026-12-09 星期三。",
      )
      .addText((text) =>
        text
          .setPlaceholder("Daily")
          .setValue(settings.dailyNotesFolder)
          .onChange(async (value) => {
            settings.dailyNotesFolder = value.trim();
            await this.host.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("输出文件夹")
      .setDesc("摘要写入的位置（默认：Distilled），必须与日记文件夹不同。")
      .addText((text) =>
        text
          .setPlaceholder("Distilled")
          .setValue(settings.outputFolder)
          .onChange(async (value) => {
            settings.outputFolder = value.trim();
            await this.host.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("回看天数")
      .setDesc("向前读取多少天，包含今天（默认：7，范围 1–365）。")
      .addText((text) => {
        text.inputEl.type = "number";
        text.inputEl.min = "1";
        text.inputEl.max = "365";
        text
          .setPlaceholder("7")
          .setValue(String(settings.lookbackDays))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value, 10);
            if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 365) {
              settings.lookbackDays = parsed;
              await this.host.saveSettings();
            }
          });
      });

    new Setting(containerEl)
      .setName("提示词模板")
      .setDesc(
        "可用占位符：{{notes}}、{{today}}、{{lookback_days}}、{{note_count}}。JSON 输出格式由系统提示词单独约束，无需写进模板。",
      )
      .setClass("journal-distiller-prompt-template")
      .addTextArea((area) => {
        area.inputEl.rows = 12;
        area.setValue(settings.promptTemplate).onChange(async (value) => {
          settings.promptTemplate = value;
          await this.host.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("重置提示词模板")
      .setDesc("恢复内置的蒸馏模板。")
      .addButton((button) =>
        button.setButtonText("恢复默认").onClick(async () => {
          settings.promptTemplate = DEFAULT_PROMPT_TEMPLATE;
          await this.host.saveSettings();
          this.display();
        }),
      );
  }
}
