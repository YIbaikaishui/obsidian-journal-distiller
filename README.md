<img src="assets/readme/hero.svg" width="100%" alt="Journal Distiller: daily notes distilled into one dated digest">

# Journal Distiller

An Obsidian community plugin that reads your recent daily notes and distills them into one dated digest. Two backends are supported:

- **HTTP endpoint** — any OpenAI-compatible chat-completions server, including an unauthenticated local gateway such as `http://127.0.0.1:3425/v1`.
- **Local model** — the desktop Claude Code CLI (`claude -p`), for users who are already signed in to Claude Code. No HTTP request and no API key.

The digest groups what matters into themes, each with:

- **Key facts & progress**
- **Todos & unfulfilled promises**
- **Reusable insights**

Every digest links back to its source notes with `[[wikilinks]]`.

## Features

- Command Palette: **Distill recent daily notes**
- Left ribbon icon (sparkles)
- Configurable backend (HTTP endpoint or local `claude` CLI), daily-notes folder, output folder, lookback window, model, endpoint, optional API key and prompt template
- Progress and completion feedback through Obsidian `Notice`
- Safe writes: only ever creates/appends one file, `<outputFolder>/<YYYY-MM-DD>-digest.md`; source daily notes are read-only
- Structured JSON parsing with a raw-text fallback when a model ignores the format
- Local-model mode runs the prompt through stdin of `claude -p`, takes the plain-text stdout as the reply, has no key of its own, and reports a clear Notice when the CLI is missing or the app is not desktop

## Install (manual)

1. Build the plugin (see Development) or use the committed `main.js`.
2. Create the folder `<your-vault>/.obsidian/plugins/journal-distiller/`.
3. Copy these files into it:
   - `main.js`
   - `manifest.json`
   - `styles.css`
4. In Obsidian: **Settings → Community plugins → Reload plugins**, then enable **Journal Distiller**.

## Settings

The settings tab is in Chinese. Fields:

| Setting | Default | Notes |
| --- | --- | --- |
| 后端 (Backend) | `HTTP 接口` | `HTTP 接口` posts to an OpenAI-compatible endpoint; `本地模型（claude CLI）` spawns `claude -p` on the desktop and reads its stdout. |
| API base URL | `https://api.openai.com/v1` | HTTP mode only. Any OpenAI-compatible base URL; `/chat/completions` is appended automatically |
| API key | _(empty)_ | HTTP mode only, and optional. Empty means no `Authorization` header is sent, so an unauthenticated local gateway works. Stored in this vault's plugin data and never logged |
| Model | `gpt-4o-mini` | HTTP mode: model name passed to `/chat/completions`. Local mode: optional, forwarded as `--model`; leave empty to use the CLI's own default |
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
npm test            # Vitest: 87 tests
npm run typecheck   # tsc --noEmit
npm run build       # typecheck + esbuild production bundle
npm run dev         # esbuild watch mode
```

Stack: TypeScript + esbuild + Vitest. `obsidian` is external in the bundle.

## Limitations

- No streaming; the whole response is requested at once.
- The model must produce JSON as instructed. If it does not, the raw reply is saved under a “Model output (not structured)” theme so nothing is lost.
- The API key is stored in plain text in `.obsidian/plugins/journal-distiller/data.json`, as is normal for Obsidian plugins. Use a dedicated key with a spending limit, or leave it empty for a local gateway.
- Desktop only (`isDesktopOnly: true`): the local-model backend spawns `claude` through `child_process`, which mobile Obsidian does not provide. HTTP mode itself would work on mobile.
- Local-model mode requires Claude Code to be installed and signed in, with `claude -p` runnable from a terminal. Obsidian launched from Finder/Dock may not inherit your shell `PATH`; if the CLI is not found, start Obsidian from a shell or make `claude` available on the system `PATH`.

## License

MIT
