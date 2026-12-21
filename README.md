# OpenCode Studio

**English** | [Русский](README.ru.md)

[![Release](https://img.shields.io/github/v/release/tymas365-debug/opencode-studio)](https://github.com/tymas365-debug/opencode-studio/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/tymas365-debug/opencode-studio/total)](https://github.com/tymas365-debug/opencode-studio/releases)
[![Stars](https://img.shields.io/github/stars/tymas365-debug/opencode-studio)](https://github.com/tymas365-debug/opencode-studio)
[![Website](https://img.shields.io/badge/website-online-ff3d6e)](https://tymas365-debug.github.io/opencode-studio/)
[![License](https://img.shields.io/github/license/tymas365-debug/opencode-studio)](LICENSE)

**A self-contained desktop studio for AI coding agents — voice-first, attention-first, and able to run on its own.** OpenCode Studio is a Windows desktop app for [OpenCode](https://opencode.ai): answers are spoken aloud, questions and permissions arrive as cards, every session is searchable, changes are reviewed line by line, and the agent keeps working while you are away.

**Why it stands out**

- **Works on its own.** The OpenCode engine is bundled in the installer (MIT) — nothing else to install. An existing OpenCode CLI and its sessions are picked up automatically.
- **Voice-first.** Gemini Live reads answers aloud (local Piper fallback offline), dictation works in the window and globally, and `Ctrl+Alt+Q` opens a quick-task window from any program — clipboard text is prefilled, screenshots can cover the whole screen or a selected area, and a built-in editor lets you draw on the screenshot before sending it to the agent.
- **Attention instead of noise.** Permissions and agent questions are cards with real choices; the "Needs attention" inbox, session board, only-when-needed notifications and auto-resume after OpenCode Go limits keep a dozen parallel chats under control.
- **Review and ship in one window.** Inline notes on diff lines, side-by-side diffs, per-file revert, "Ship it" (commit → push → PR → watch checks), PR steward (review comments, rebase, changelog), project checks, and isolated worktree copies for multi-model runs.
- **Models and money under control.** OpenCode Go meters (5 hours / week / month), fallback model on limit, model arena with a personal leaderboard, exact context breakdown, token and cost analytics, local Ollama VRAM and speed readouts.
- **Autonomy tab.** Project memory and full-history search, night queue with event triggers and a morning brief, local artifacts, project profiles with setup/run/archive scripts, specs with readiness checks and drift reports, secrets with a key-leak scanner, health doctor and warm-up, a no-code builder for commands/agents/skills, **Direct Go API mode** (own mini-agent on an `oc_sk_…` key, no OpenCode service needed) and an **ACP center** for other CLI agents.
- **Private by design.** Local-first, no telemetry; broadcast blur mode (`Ctrl+Shift+B`), secret masking, phone access off by default — everything runs on your machine.

**[⬇ Download for Windows](https://github.com/tymas365-debug/opencode-studio/releases/latest)** - v1.8.0, 474 MB, installs into your user folder without admin rights; the OpenCode engine is included. Free, MIT.

![OpenCode Studio in action](docs/screenshots/demo.gif)

## What it does

- **Streaming chat** — text, model reasoning and tool calls. Neighbouring answers of one turn are grouped into a single block.
- **Agent questions** — when the model asks, a card appears with choices (single/multiple, yes/no, free text). The answer goes straight back into the session.
- **Attachments** — images and files are shown in the message; an image opens full screen and pages through with the arrow keys. Screenshots a tool took, recordings and audio the agent produced are drawn right under its call, with a player and the same viewer.
- **Browser beside the chat** — links in answers open in a built-in browser panel with tabs, so a sign-in (Instagram, for example) stays inside the app and is remembered next time.
- **Agent-driven browser** — a built-in OpenCode plugin gives the model tools to open a page, read its text and elements, click, type, run JavaScript and take a screenshot in that same pane. You sign in yourself and the agent keeps working in the same session. The plugin lives in `~/.config/opencode/plugins/opencode-studio-browser.js`; remove the file to remove the tools.
- **Sessions** — search by title, the whole history (not just the last 50), and auto-scroll to the newest message when you open or switch a chat.
- **Models and skills** — model catalogue with prices and context; attach a skill to the next message in one click.
- **Machine** — video memory, Ollama models loaded and on disk, and how fast each model actually answers your own tasks.
- **Usage** — tokens, cache and cost per session.
- **Voice** — read answers aloud and dictate (details below).
- **GitHub** — repository, branch, pull requests and checks through `gh`. A section of its own, no PIN.
- **Tools** — session goal, multi-run across models, two sessions side by side, console, diff review, background jobs.
- **Isolated runs** — in a multi-run every model works in its own copy of the project, so the models cannot overwrite each other's changes.
- **Themes and preview** — colour palettes and a local page next to the chat.
- **Rating and feedback** — five stars, a field for what should improve, and a prefilled GitHub issue. Nothing is sent on its own: the studio still has no telemetry.
- **Updates** — the current version, a channel check, and a folded "what changed" list that ships with the app and needs no network.
- **Notepad** — a small window over the studio: drag it, resize it, pin it in place, or pop it out into a separate window above every program.
- **Files** — the whole project: folders, reading files, searching names and contents, and one button to send a file to the chat.
- **MCP and plugins** — what the agent can call: servers with their connection status and the installed plugins.
- **Checks and schedule** - the project's npm scripts in one click, a failed run sent to the agent, and recurring tasks on a timer.
- **Autonomy** - a whole section for running Studio on its own: project memory and history search, a night queue with event triggers and a morning brief, local artifacts, project profiles with setup/run/archive scripts, a model arena with your personal leaderboard, specs with readiness checks and drift reports, secrets and saved permissions with a key-leak scanner, a health doctor with warm-up, a library builder for commands/agents/skills, a **Direct Go API mode** (own mini-agent on your `oc_sk_…` key, no OpenCode service needed) and an **ACP center** for other CLI agents.
- **Self-contained installer** - the OpenCode engine (`opencode-cli.exe`, MIT) is bundled in the installer (`vendor/opencode`), so a fresh Windows PC does not need a separate OpenCode install. An existing CLI is still picked up if you prefer it.

![Models](docs/screenshots/models.png)

## Install

1. Nothing else to install: the OpenCode engine is built into the installer (MIT, `resources/opencode`). An existing OpenCode installation is still used if you prefer it.
2. Download the installer from the **[latest release](https://github.com/tymas365-debug/opencode-studio/releases/latest)** (~474 MB) and run it. No administrator rights: it installs into `%LOCALAPPDATA%\Programs\OpenCode Studio`.
3. Open Studio. Your existing OpenCode sessions appear on their own - nothing to configure, nothing to migrate. Close it any time; it does not change your OpenCode setup.

Voice components are bundled: no Python, Node or ffmpeg required.

### Build from source

```bash
npm install
npm run dist      # release/OpenCode Studio Setup <version>.exe
```

For development:

```bash
npm run dev       # http://localhost:5273
```

## Voice

Pick the engine in **Settings → Voice**:

| Engine | What it does |
|---|---|
| **Gemini Live → Piper** | Cloud voice first; local Piper when the network or proxy is unavailable |
| **Gemini Live** | Cloud only; shows an error when it cannot connect |
| **Piper** | Local only, works offline |

- **Read every answer aloud** — reads each finished answer. A short "Starting: …" line is spoken at the beginning of a turn.
- **Gist only** — the default: about 600 characters without code, tables or links, ending with "the rest is on screen". Turn it off to hear the whole answer.
- **Dictation** — `Ctrl+Shift+M` in the window or `Ctrl+Alt+Space` from any app: the shell registers the key and brings the window forward. One press starts recording, the next stops it and inserts the text.
- **Typing wins** — a keystroke in any input stops the reading instead of talking over you.
- **Gemini Live** reads text verbatim and does not spend the Gemini TTS quota. It needs the internet; in restricted regions turn on a VPN or proxy, otherwise the voice falls back to Piper.

![Voice](docs/screenshots/voice.png)

## Run copies

A multi-run sends one task to two or three sessions. So that the models do not write into the same folder, each one gets its own copy of the project:

- a git project with a clean tree → `git worktree`: cheap, and diffs keep working;
- uncommitted changes present → the same worktree plus a snapshot of those changes and of the new files, so the agent sees them;
- a project without git (or without commits) → a full copy of the folder, `.git` included, otherwise the diff view of that session would be empty.

Copies live in `%LOCALAPPDATA%\opencode-studio\runs` (override with `STUDIO_RUNS_DIR`). `node_modules` is not copied: it is linked, so a run does not need a fresh install.

A copy is where the agent's work lives, so it is never deleted on its own. To remove one use the button in the run panel (it asks first); copies older than a day are offered for removal at startup. The “each model gets its own copy” switch sits in the multi-run dialog.

## Machine

The Machine section shows what is happening to video memory and which models are actually fast on this computer.

- **Video memory** — used and total per NVIDIA card, plus temperature and load, from `nvidia-smi`.
- **In memory now** — what Ollama holds right now, with “unload” and “unload all”. The files stay on disk.
- **Installed locally** — models on disk with size, parameter count and quantization. Anything bigger than video memory is marked “will not fit”.
- **Speed** — tokens per second from replies **already produced**: first token to last, median across replies. Not a benchmark: the numbers come from your tasks on your machine.

Speed is computed from recent sessions and cached for three minutes, so the screen opens immediately.

## GitHub

1. Install [GitHub CLI](https://cli.github.com/) and sign in: `gh auth login`.
2. Open the **GitHub** section in the rail (Ctrl+7).
3. Set "Repository folder" to your git project — branch, PRs and checks load automatically.

Failing checks can be sent to the agent with one click. The token stays in `gh`; the app never reads it.

## Shortcuts

| Keys | Action |
|---|---|
| `Ctrl+K` | Command palette |
| `Ctrl+1…9`, `Ctrl+,` | Jump between sections |
| `Ctrl+`` ` | Console |
| `Ctrl+Shift+L` | Read the last answer aloud |
| `Ctrl+Shift+M`, `Ctrl+Alt+Space` | Voice input (the second works from any window) |
| `Enter` / `Shift+Enter` | Send / new line |

## Tests and build

```bash
npm test          # build + 91 Playwright end-to-end tests
npm run build     # build only
npx oxlint        # linter
```

## Limitations

- OpenCode rejects attachments larger than **20 MB**; give the agent a path for big files.
- The build and installer target **Windows**.
- Studio was checked up to **OpenCode 2.5**: on a newer version some features may lag. **Settings → compatibility** shows what your service actually answers, with a re-check button. When something breaks, the same screen lists the last API errors and has **Copy the report**: one text block with versions and paths, no passwords.
- Gemini Live needs the internet and, in restricted regions, a VPN or proxy.
- The installer is unsigned, so SmartScreen may warn: "More info" → "Run anyway".

## If this saved you some scrolling

Then it is already doing its job. Two things help a spare-time project more than you would expect:

- **A star on GitHub.** It is not vanity: curated lists only accept projects that already have stars, so one click opens doors that a thousand words cannot.
- **A link to someone who lives in a terminal.** One person with the same annoyance is worth more than ten upvotes.

If something is broken, tell me in [issues](https://github.com/tymas365-debug/opencode-studio/issues) - a specific complaint is more useful than a kind word.

## Русская версия

Русское описание — в [README.ru.md](README.ru.md).

## License

See [LICENSE](LICENSE).
