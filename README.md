# Journal Distiller

An Obsidian community plugin that reads your recent daily notes and distills them into one dated digest using any OpenAI-compatible chat-completions endpoint.

The digest groups what matters into themes, each with:

- **Key facts & progress**
- **Todos & unfulfilled promises**
- **Reusable insights**

Every digest links back to its source notes with `[[wikilinks]]`.

## Features

- Command Palette: **Distill recent daily notes**
- Left ribbon icon (sparkles)
- Configurable daily-notes folder, output folder, lookback window, model, endpoint, API key and prompt template
- Progress and completion feedback through Obsidian `Notice`
- Safe writes: only ever creates/appends one file, `<outputFolder>/<YYYY-MM-DD>-digest.md`; source daily notes are read-only
- Structured JSON parsing with a raw-text fallback when a model ignores the format

## Install (manual)

1. Build the plugin (see Development) or use the committed `main.js`.
2. Create the folder `<your-vault>/.obsidian/plugins/journal-distiller/`.
3. Copy these files into it:
   - `main.js`
   - `manifest.json`
   - `styles.css`
4. In Obsidian: **Settings → Community plugins → Reload plugins**, then enable **Journal Distiller**.

## Settings

| Setting | Default | Notes |
| --- | --- | --- |
| API base URL | `https://api.openai.com/v1` | Any OpenAI-compatible base URL; `/chat/completions` is appended automatically |
| API key | _(empty)_ | Sent only as a Bearer token; stored in this vault's plugin data and never logged |
| Model | `gpt-4o-mini` | Model name passed to `/chat/completions` |
| Daily notes folder | `Daily` | Must contain dated notes; the date is read from the file name (`2026-12-09` or `2026-12-09 Wednesday`) |
| Output folder | `Distilled` | Must differ from the daily notes folder |
| Lookback days | `7` | Inclusive window ending today |
| Distillation prompt template | built-in | Placeholders: `{{today}}`, `{{lookback_days}}`, `{{note_count}}`, `{{notes}}` |

## Usage

1. Write daily notes named like `Daily/2026-12-09.md`.
2. Run **Distill recent daily notes** from the Command Palette or click the ribbon icon.
3. Open the new note in `Distilled/`.
4. Running it again on the same day appends a timestamped section to the same digest instead of overwriting it.

## Safety guarantees

- The plugin never modifies or deletes anything outside `<outputFolder>/<date>-digest.md`.
- The output folder is refused if it equals the daily notes folder.
- A write is refused if its target would collide with a source note.
- Folder paths with `..` are rejected.
- The API key is never written to logs, notices or error messages.

## Development

```bash
npm install
npm test            # Vitest: 62 tests
npm run typecheck   # tsc --noEmit
npm run build       # typecheck + esbuild production bundle
npm run dev         # esbuild watch mode
```

Stack: TypeScript + esbuild + Vitest. `obsidian` is external in the bundle.

## Limitations

- No streaming; the whole response is requested at once.
- The model must produce JSON as instructed. If it does not, the raw reply is saved under a “Model output (not structured)” theme so nothing is lost.
- The API key is stored in plain text in `.obsidian/plugins/journal-distiller/data.json`, as is normal for Obsidian plugins. Use a dedicated key with a spending limit.
- Desktop and mobile both run it; requests go through Obsidian's `requestUrl`, so no CORS setup is needed.

## License

MIT
