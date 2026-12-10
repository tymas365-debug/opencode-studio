# OpenCode Studio

[![Release](https://img.shields.io/github/v/release/tymas365-debug/opencode-studio)](https://github.com/tymas365-debug/opencode-studio/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/tymas365-debug/opencode-studio/total)](https://github.com/tymas365-debug/opencode-studio/releases)
[![Stars](https://img.shields.io/github/stars/tymas365-debug/opencode-studio)](https://github.com/tymas365-debug/opencode-studio)
[![Website](https://img.shields.io/badge/website-online-ff3d6e)](https://tymas365-debug.github.io/opencode-studio/)
[![License](https://img.shields.io/github/license/tymas365-debug/opencode-studio)](LICENSE)

**Hear your agent's answers, answer its questions in one click, and find any conversation again.** OpenCode Studio is a desktop window for [OpenCode](https://opencode.ai) built around the three things a terminal does badly: listening, asking, and remembering.

Studio does not replace OpenCode. It shows the real thing: messages, tool calls, tokens, sessions and checks come from your local OpenCode service.

Already using the official OpenCode desktop app? Studio is not a competitor to it — it adds spoken answers, agent questions rendered as cards with choices, search across the whole session history, and a per-session token/cost panel.

![OpenCode Studio in action](docs/screenshots/demo.gif)

## What it does

- **Streaming chat** — text, model reasoning and tool calls. Neighbouring answers of one turn are grouped into a single block.
- **Agent questions** — when the model asks, a card appears with choices (single/multiple, yes/no, free text). The answer goes straight back into the session.
- **Attachments** — images and files are shown in the message; an image opens full screen and pages through with the arrow keys.
- **Sessions** — search by title, the whole history (not just the last 50), and auto-scroll to the newest message when you open or switch a chat.
- **Models and skills** — model catalogue with prices and context; attach a skill to the next message in one click.
- **Usage** — tokens, cache and cost per session.
- **Voice** — read answers aloud and dictate (details below).
- **GitHub** — repository, branch, pull requests and checks through `gh`. Lives in the admin panel.
- **Tools** — session goal, multi-run across models, two sessions side by side, console, diff review, background jobs.
- **Themes and preview** — colour palettes and a local page next to the chat.

![Models](docs/screenshots/models.png)

## Install

Grab the installer from the **[latest release](https://github.com/tymas365-debug/opencode-studio/releases/latest)**.

Or build it yourself:

```bash
npm install
npm run dist      # release/OpenCode Studio Setup <version>.exe
```

The installer needs no administrator rights and installs into `%LOCALAPPDATA%\Programs\OpenCode Studio`. Voice components are bundled: no Python, Node or ffmpeg required.

For development:

```bash
npm run dev       # http://localhost:5273
```

You need a working **OpenCode** installation — it is the only external dependency. Studio finds its CLI and starts the background service when needed.

## Voice

Pick the engine in **Settings → Voice**:

| Engine | What it does |
|---|---|
| **Gemini Live → Piper** | Cloud voice first; local Piper when the network or proxy is unavailable |
| **Gemini Live** | Cloud only; shows an error when it cannot connect |
| **Piper** | Local only, works offline |

- **Read every answer aloud** — reads each finished answer. A short "Starting: …" line is spoken at the beginning of a turn.
- **Dictation** — `Ctrl+Shift+M`, recognised locally with whisper.cpp.
- **Gemini Live** reads text verbatim and does not spend the Gemini TTS quota. It needs the internet; in restricted regions turn on a VPN or proxy, otherwise the voice falls back to Piper.

![Voice](docs/screenshots/voice.png)

## GitHub

1. Install [GitHub CLI](https://cli.github.com/) and sign in: `gh auth login`.
2. Open **Settings → admin (PIN) → "Open GitHub"**.
3. Set "Repository folder" to your git project — branch, PRs and checks load automatically.

Failing checks can be sent to the agent with one click. The token stays in `gh`; the app never reads it.

## Shortcuts

| Keys | Action |
|---|---|
| `Ctrl+K` | Command palette |
| `Ctrl+1…9` | Jump between sections |
| `Ctrl+`` ` | Console |
| `Ctrl+Shift+L` | Read the last answer aloud |
| `Ctrl+Shift+M` | Voice input |
| `Enter` / `Shift+Enter` | Send / new line |

## Tests and build

```bash
npm test          # build + 38 Playwright end-to-end tests
npm run build     # build only
npx oxlint        # linter
```

## Limitations

- OpenCode rejects attachments larger than **20 MB**; give the agent a path for big files.
- The build and installer target **Windows**.
- Gemini Live needs the internet and, in restricted regions, a VPN or proxy.
- The installer is unsigned, so SmartScreen may warn: "More info" → "Run anyway".

## Русская версия

Русское описание — в [README.ru.md](README.ru.md).

## License

See [LICENSE](LICENSE).
