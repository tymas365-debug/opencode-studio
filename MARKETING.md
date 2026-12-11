# Готовые тексты для публикации

Ссылка на репозиторий: https://github.com/tymas365-debug/opencode-studio
Установщик: https://github.com/tymas365-debug/opencode-studio/releases/latest

## Reddit — r/SideProject

**Title:** I built a friendly desktop client for OpenCode (chat, voice, agent questions)

**Body:**
OpenCode is great in the terminal, but I wanted a proper window for it — with history, images, voice and a project panel. So I made OpenCode Studio.

What's inside:
- streaming chat with tool calls and reasoning
- when the agent asks a question, you get a card with choices instead of a wall of text
- images open full screen, sessions have search and full history
- voice: cloud Gemini Live or fully local Piper
- GitHub PRs and checks in one place

It does not replace OpenCode — it talks to your local service. Windows installer, MIT, 87 e2e tests.

Repo: https://github.com/tymas365-debug/opencode-studio

Happy to answer anything.

## Reddit — r/selfhosted

**Title:** OpenCode Studio — a local desktop client for OpenCode

**Body:**
For those running OpenCode locally: I made a desktop client that talks to the local service over its own API. Nothing is sent to a third-party server; the service password never reaches the UI.

Features: streaming chat, tool calls, agent questions with options, image viewer, session search, voice (cloud or local), GitHub checks, themes.

Windows installer (no admin rights), MIT license, tests included.

https://github.com/tymas365-debug/opencode-studio

## Hacker News — Show HN

**Title:** Show HN: OpenCode Studio – a desktop client for OpenCode

**Text:**
I use OpenCode every day and missed a real window for it: history, images, voice, PR checks. So I built a small Electron client that talks to the local OpenCode service.

Highlights: streaming chat with tool/reasoning pills, agent questions rendered as choice cards, full session history with search, full-screen image viewer, voice answers via Gemini Live with a local Piper fallback, GitHub panel behind an admin PIN.

The installer is Windows-only for now, unsigned, MIT. 87 Playwright tests cover the UI.

Code and screenshots: https://github.com/tymas365-debug/opencode-studio

Feedback welcome — especially on what breaks on your machine.

## Product Hunt

**Tagline:** A friendly desktop window for OpenCode

**Description:**
OpenCode Studio is a desktop client for OpenCode: streaming chat with tool calls, agent questions with answer choices, image viewer, session search, voice answers (cloud or local) and GitHub checks. It connects to your local OpenCode service, so your data stays on your machine. Windows installer, MIT.

**First comment:**
I built this because the terminal is great for the agent and bad for reading long answers. The studio keeps the agent's work visible: tools, reasoning, tokens, diffs. Voice works both ways — Gemini Live when online, local Piper when not. Would love feedback on the setup flow.

## Habr (RU)

**Заголовок:** Как я сделал окно для OpenCode: чат, голос и вопросы агента

**Текст:**
OpenCode отлично работает в терминале, но длинные ответы, диффы и картинки в нём читать неудобно. Я сделал OpenCode Studio — локальный клиент, который подключается к сервису OpenCode и показывает его работу в обычном окне.

В статье: архитектура (Electron + локальный сервер + SSE), как сделаны вопросы агента с вариантами, просмотр картинок, поиск по всей истории сессий, озвучка через Gemini Live с откатом на Piper, и почему часть вещей пришлось переписать после обновления OpenCode.

Код и установщик: https://github.com/tymas365-debug/opencode-studio

## Telegram (RU, короткий)

OpenCode Studio — окно для OpenCode: чат со стримингом, вопросы агента с вариантами ответа, картинки, поиск по всем сессиям, голос (Gemini Live / локальный Piper) и проверки GitHub.

Windows-установщик, MIT, без телеметрии — подключается только к вашему локальному OpenCode.

https://github.com/tymas365-debug/opencode-studio

## Twitter/X (короткий)

Made a desktop window for OpenCode: streaming chat, agent questions as choice cards, full session history, full-screen images, voice (Gemini Live / local Piper), GitHub checks.

Local-only, MIT, Windows installer.
https://github.com/tymas365-debug/opencode-studio

## Правила, чтобы не слить запуск

1. Не постить одну и ту же ссылку во все сообщества в один час — за это банят. По одному посту в день.
2. В каждом сообществе сначала прочитать правила про self-promotion.
3. Отвечать на комментарии в первые 2–3 часа — алгоритмы это любят.
4. В постах давать скриншот/гифку, а не только ссылку.
5. Просить не «поставьте звезду», а «попробуйте и скажите, что сломалось».
