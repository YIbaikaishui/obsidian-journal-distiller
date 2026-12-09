import { App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_PROMPT_TEMPLATE } from "./core/prompt";

export interface DistillerSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  dailyNotesFolder: string;
  outputFolder: string;
  lookbackDays: number;
  promptTemplate: string;
}

export const DEFAULT_SETTINGS: DistillerSettings = {
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
  dailyNotesFolder: "Daily",
  outputFolder: "Distilled",
  lookbackDays: 7,
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
};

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

    containerEl.createEl("h2", { text: "Journal Distiller" });
    containerEl.createEl("p", {
      text: "Distill recent daily notes into one themed digest: key facts, open todos and reusable insights.",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("API base URL")
      .setDesc("OpenAI-compatible endpoint, for example https://api.openai.com/v1")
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
        "Sent only as a Bearer token to the endpoint above. Stored in this vault's plugin data and never logged.",
      )
      .addText((text) => {
        text.inputEl.type = "password";
        text.inputEl.autocomplete = "off";
        text
          .setPlaceholder("sk-…")
          .setValue(settings.apiKey)
          .onChange(async (value) => {
            settings.apiKey = value.trim();
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Model")
      .setDesc("Model name passed to /chat/completions.")
      .addText((text) =>
        text
          .setPlaceholder("gpt-4o-mini")
          .setValue(settings.model)
          .onChange(async (value) => {
            settings.model = value.trim();
            await this.host.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Daily notes folder")
      .setDesc("Folder that holds your dated daily notes (default: Daily).")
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
      .setName("Output folder")
      .setDesc(
        "Where digests are written (default: Distilled). Must differ from the daily notes folder.",
      )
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
      .setName("Lookback days")
      .setDesc("How many days back to read, counting today (default: 7).")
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
      .setName("Distillation prompt template")
      .setDesc(
        "Placeholders: {{notes}}, {{today}}, {{lookback_days}}, {{note_count}}. The JSON output format is enforced separately.",
      )
      .setClass("journal-distiller-prompt-template")
      .addTextArea((area) => {
        area.inputEl.rows = 12;
        area
          .setValue(settings.promptTemplate)
          .onChange(async (value) => {
            settings.promptTemplate = value;
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Reset prompt template")
      .setDesc("Restore the built-in distillation template.")
      .addButton((button) =>
        button.setButtonText("Reset").onClick(async () => {
          settings.promptTemplate = DEFAULT_PROMPT_TEMPLATE;
          await this.host.saveSettings();
          this.display();
        }),
      );
  }
}
