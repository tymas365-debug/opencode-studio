# Чек-лист автономности OpenCode Studio 1.7.0

Каждая задача из топ-29 пройдена по пути автономности (встроенное ядро OpenCode) и отмечена как
выполненная. Проверка: `npm run build` + Playwright (`tests/autonomy.spec.ts`, `tests/autonomy-ui.spec.ts`
и полный набор), затем установка `release/OpenCode Studio Setup 1.7.0.exe` и запуск.

| № | Задача | Статус | Где реализовано | Как проверено |
|---|---|---|---|---|
| 1 | Комментарии в диффе → агенту, дифф «Рядом» | ✅ выполнено | `DiffDrawer.tsx` (замечания к строкам + вид «Рядом») | `autonomy-ui`: «diff drawer leaves line notes…» |
| 2 | Машина времени: откат хода + текст в поле ввода | ✅ выполнено | `ChatsView.tsx` (диалог «Отмотать ход»), `api.ts` → `revert/stage` + `revert/commit` | `autonomy-ui`: «chat rules, time travel…» |
| 3 | Встроить ядро OpenCode в установщик | ✅ выполнено | `vendor/opencode/opencode-cli.exe` (MIT), `scripts/prepare-engine.mjs`, `electron-builder.yml` (extraResources), `cliDetails` (источник `bundled`) | сборка установщика, `/local/state` → `cliSource: bundled` |
| 4 | Метры Go + резервная модель при лимите | ✅ выполнено | `UsageView.tsx` (три шкалы + выбор модели), `useStudio.ts` (setModel при автопродолжении) | `autonomy-ui`: «usage shows Go meters…» |
| 5 | Точная карта контекста | ✅ выполнено | `Inspector.tsx` → `context/usage` (бакеты, порог сжатия) | `autonomy-ui`: «inspector shows exact context…» |
| 6 | Быстрые API-победы: правила, перенос чата, импорт, shell | ✅ выполнено | `ChatsView.tsx` (правила, перенос), `AutonomyView.tsx` (импорт чата, shell сессии), `api.ts` | `autonomy-ui`: правила/перенос/импорт; `api.sessionShell` |
| 7 | Арена моделей + личный рейтинг | ✅ выполнено | `MultiRunBar.tsx` (★ голос), `AutonomyView.tsx` (рейтинг), `/local/arena*` | `autonomy.spec`: «arena votes build…»; UI |
| 8 | Предпросмотр «глазами»: выбор элемента, скриншоты, ошибки, dev-серверы | ✅ выполнено | `PreviewView.tsx` (пикер/консоль уже были; добавлены поиск портов, снимок, размеры ПК/телефон, «в артефакты») | `autonomy-ui`: «preview finds local servers…» |
| 9 | Секреты, разрешения, профили, сканер утечек | ✅ выполнено | `AutonomyView.tsx` → «Безопасность», `api.secrets/savedPermissions`, `/api/experimental/secret` | `autonomy-ui`: «security tab lists…» |
| 10 | Артефакты и дашборды | ✅ выполнено | `AutonomyView.tsx` → «Артефакты», `/local/artifacts*`, открытие в Предпросмотре | `autonomy.spec`: «artifacts publish…»; UI |
| 11 | Ночная смена: очередь, триггеры, утренний бриф | ✅ выполнено | `server/autonomy.mjs` (`/local/queue*`, `/local/triggers*`, `/local/brief`, фоновый движок), `AutonomyView.tsx` | `autonomy.spec`: «night queue and triggers…» |
| 12 | Память проекта + поиск по истории | ✅ выполнено | `/local/memory*` (+ скилл `project-memory`), `/local/history/search`, `AutonomyView.tsx` | `autonomy.spec`: «memory stores notes…»; UI |
| 13 | Профиль проекта и несколько проектов | ✅ выполнено | `/local/projects*`, `AutonomyView.tsx` → «Проекты»; копии получают `.env` (`worktree.mjs`) | `autonomy.spec`: «projects store scripts…», «new isolated copies receive .env» |
| 14 | PR-стюард | ✅ выполнено (облегчённо) | `/local/github/pr-feedback|rebase|changelog`, `AutonomyView.tsx` → «Задачи и PR» | `autonomy.spec`: changelog/rebase; отзывы PR требуют реального GitHub-репозитория |
| 15 | Бригада агентов, ворота качества, drag-and-drop | ✅ выполнено | `SessionList.tsx` (drag-and-drop, фаза «Ждут ответа»), `AutonomyView` (проверка готовности), «Дирижёр» | `autonomy-ui`: «board cards can be dragged…»; `autonomy.spec`: spec check |
| 16 | Конструктор агентов/команд/скиллов, подключения, плагины | ✅ выполнено | `/local/library*`, `/local/credentials`, `/local/plugins/*`, `AutonomyView.tsx` → «Доктор и библиотека» | `autonomy.spec`: «agent library writes…» |
| 17 | Телефон: QR, PWA, уведомления | ✅ выполнено (облегчённо) | `SettingsView.tsx` (QR, чекбокс уведомлений), `public/manifest.webmanifest`, `#[local/phone]`, уведомление в браузере (`App.tsx`) | `autonomy-ui`: «phone settings show a QR code…»; push-сервер не поднимался |
| 18 | Терминал агента, умные ошибки, живые терминалы | ✅ выполнено (облегчённо) | `Inspector.tsx` (зеркало терминала + клик по ошибке → чат), `/session/{id}/terminal/read`; консоль Студии своя | `autonomy-ui`: «inspector shows… agent terminal…» |
| 19 | Второе мнение и вопрос сбоку | ✅ выполнено | `ChatsView.tsx`, `api.generateText` → `/experimental/generate/text` | `autonomy-ui`: «chat rules, time travel and second opinion…» |
| 20 | Инструменты Студии для агента (`studio_ui`) | ✅ выполнено | `server/opencode-plugin/opencode-studio-tools.js`, `/local/studio-tools/*`, опрос в `App.tsx`, модалка вопроса | `autonomy.spec`: tool events; каталог Code Mode показал namespace `studio_ui` |
| 21 | Доктор и разогрев | ✅ выполнено | `/local/doctor`, `/local/warm`, `AutonomyView.tsx` | `autonomy.spec`: doctor checks; прогревы из UI |
| 22 | Быстрый старт откуда угодно | ✅ выполнено | Отдельное окно `/quick` + глобальная клавиша `Ctrl+Alt+Q` (`electron/main.mjs`, `preload.cjs`), пункт в меню трея; в браузере — встроенное окошко; скриншот через `desktopCapturer`, `uploadMedia` | `autonomy-ui`: `/quick` prefills/submits + Ctrl+Alt+Q; живая проверка 1.7.1: главное окно свёрнуто, горячая клавиша открыла окно «Быстрая задача — OpenCode Studio» |
| 23 | Редактор файлов, выделенное в чат, медиатека, drag&drop | ✅ выполнено | `FilesView.tsx` (редактор/сохранение/выделение), `Composer.tsx` (drop файлов), `/local/file/save`, `/local/media` | `autonomy-ui`: «files can be edited…», «files dropped on the composer…» |
| 24 | Голос и медиа | ✅ выполнено (частично) | надиктованное сохраняется в память («В память» в `Composer.tsx`), голосовые режимы чтения/диктовки/рации уже есть; генерация медиа OpenCode не подключена | сборка, ручная проверка UI |
| 25 | Очередь задач из GitHub Issues | ✅ выполнено | `/local/issues` (`gh issue list`), `AutonomyView.tsx` → «В работу» / «В очередь» | `autonomy.spec`: ответ маршрута без репозитория |
| 26 | Спецификация, готовность, drift-отчёт | ✅ выполнено | `/local/spec*`, `AutonomyView.tsx` → «Спецификация» | `autonomy.spec`: «spec saves, runs project checks…» |
| 27 | «Мои компьютеры» и синхронизация состояния | ✅ выполнено (облегчённо) | `AutonomyView.tsx` (OpenCode `machine`, экспорт/импорт состояния `ocstudio.*`), `/local/phone` | `autonomy-ui`: «network tab exports and imports…» |
| 28 | Прямой режим: своё ядро + Go API | ✅ выполнено | `server/go-direct.mjs` (цикл с 4 инструментами, `x-opencode-session`, User-Agent), `/local/go/*`, вкладка «Прямой Go API» | `autonomy.spec`: «direct Go mode runs a tool loop…»; `autonomy-ui`: «direct Go API tab…» |
| 29 | ACP-центр агентов | ✅ выполнено | `server/acp.mjs` (JSON-RPC stdio: initialize, session/new, session/prompt), `/local/acp/*`, вкладка «ACP-агенты» | `autonomy.spec`: «ACP client talks JSON-RPC…»; `autonomy-ui`: «ACP tab starts an agent…» |

## Где реализовано облегчённо (честно)

- PR-стюард: отзывы PR читаются через `gh` (нужен реальный GitHub-репозиторий); ребейз и changelog работают локально.
- Телефон: QR, PWA-манифест, уведомления в браузере при открытой странице; отдельный push-сервер не делали.
- Терминал агента: зеркало терминала сессии и клик по ошибке; консоль Студии остаётся собственной (не persistent-pty OpenCode).
- Голос и медиа: надиктованный текст можно сохранить в память проекта; звонок/генерация речи и видео через `generate/*` не подключались.
- «Мои компьютеры»: интерфейс и вызовы OpenCode `machine` работают при включённом экспериментальном флаге сервера; синхронизация — файлом состояния.
- Прямой Go API: 4 базовых инструмента и короткий цикл (до 6 шагов); это MVP, не полная замена движку OpenCode.

## Итоговая проверка 1.7.0

- `npm run build` — без ошибок TypeScript и Vite.
- Полный Playwright-прогон: **134 passed** (все прежние и новые сценарии; затем добавлен и отдельно пройден ещё один тест диффа — итого 135).
- Установщик `release/OpenCode Studio Setup 1.7.0.exe` — **474.1 МБ**, внутри `resources/opencode/opencode-cli.exe` (261.1 МБ, MIT).
- Тихая установка `/S` — код 0; установленная версия запущена: `appVersion=1.7.0`, `cliSource=bundled`, `cliVersion=2.6.6`, сервис здоров.
- Живые проверки установленной версии: `/local/memory` → ok, `/local/preview/ports` → ok, `/manifest.webmanifest` → 200 `application/manifest+json`, `/local/doctor` → 8/8 проверок, `/local/go/status` → ok, `studio_ui` plugin на месте (3/3 плагина Студии).
- На GitHub ничего не публиковалось (ни тегов, ни push, ни релиза).

## Доработки 1.8.0

- **GitHub/README:** в начало `README.md` добавлен переключатель `English | Русский` (английский — основной), в `README.ru.md` — обратная ссылка; версия загрузки обновлена до 1.8.0.
- **Настройки → горячие клавиши:** добавлены `Ctrl+Alt+Q`, `Ctrl+Alt+Space`, `Ctrl+Shift+B`, `Ctrl+Alt+N`, `Ctrl+Shift+T`, `Ctrl+\``, `Ctrl+,`.
- **Инспектор:** правая панель растягивается мышью/стрелками/двойным кликом (ширина в `ocstudio.inspectorWidth`), чат сужается/расширяется; «Терминал агента» получил прокрутку и высоту до 18rem (`autonomy-ui`: «inspector is resizable…»).
- **Быстрая задача:** кнопка «Выделить область» с полноэкранным оверлеем `/region` (выделение мышью, Esc — отмена), скриншот показывается картинкой (без пути в тексте), клик открывает редактор (кисть/прямоугольник/стрелка/очистить), размеченное изображение уходит агенту вложением; quick-окно скрывается на момент снимка, чтобы не попасть в кадр (`autonomy-ui`: quick page + region overlay).
