# Nomad-Tools

Переносимый набор инструментов для разработки с ИИ-агентами. Копируешь папку в любой проект — и у агента появляются команда LLM-ролей, память о проекте, MCP-сервер, готовые скиллы и удобная работа с ключами. Название «Nomad» — потому что toolkit кочует между проектами: ничего не привязано к конкретной игре или репозиторию.

Работает с **Claude Code, Codex, Gemini CLI, Cursor, OpenCode** и любым агентом, читающим `AGENTS.md`. Единственная зависимость — Node.js 20+ (и пакет `three` для проверок моделей). Всё остальное — чистый JavaScript без сборки и без платных сервисов.

## Что внутри

| Инструмент | Что делает |
|---|---|
| **Установщик** (`tools/install.mjs`) | Одной командой раскладывает скиллы по папкам всех агентов, прописывает MCP-сервер в их конфиги и дописывает блок в `AGENTS.md`. Повторный запуск безопасен. |
| **Команда LLM-ролей** (`tools/team/`) | Пайплайн из четырёх ролей: аналитик кода → гейм-дизайнер → техлид → ревьюер. Роли работают параллельно, видят собранный код проекта, скиллы и факты о проекте. Политика моделей настраивается: `free-only` (по умолчанию — только бесплатные), `allow-list` (только выбранные) или `allow-paid` (любые). Перед каждым запросом модель сверяется с живым каталогом шлюза. |
| **Модель мира проекта** (`tools/team/world.mjs`) | Копилка фактов о проекте (`team/world.json`): что где лежит, какие проверки обязательны, какие решения приняты. Факты подставляются в промпты ролей и обновляются после каждого прогона. |
| **Ключи и провайдеры** (`tools/team/keys.mjs`) | Ключи хранятся только в `.env` (в `.gitignore`) и никогда не печатаются. Встроены шлюзы Kilo Code и OpenRouter; свой любой OpenAI-совместимый шлюз добавляется с адресом и белым списком бесплатных моделей. |
| **MCP-сервер** (`mcp/server.mjs`) | Свой MCP-сервер без зависимостей: инструменты `project_facts`, `project_fact_add`, `skills_list`, `check_models`, `self_test`, `team_run`. |
| **Скиллы** (`skills/`, `skills-extra/`) | 12 геймдев-скиллов (three.js-сцена, свет, GLTF, ощущения от боя, ИИ, баланс, уровни, UI, производительность, процедурная генерация, рогалик) + скилл анимаций `animate` (MIT, Emil Kowalski). Каталог необязательных внешних паков — `catalog/external.json`. |
| **Проверки** (`tools/checks/`) | Целостность toolkit, GLB-модели, смоук-тесты врагов и оружия в запущенной игре. |
| **Шаблоны ключей** (`KEY-TEMPLATES.md`) | Готовые сообщения, которые человек копирует в чат агенту: «вот ключ», «вот свой шлюз и адрес». |

## Быстрый старт

```bash
npm install            # ставит three (в самом тулките postinstall ничего не ставит)
node run.mjs self-test # проверка целостности toolkit
node run.mjs keys      # какие шлюзы есть и где задан ключ (значения не выводятся)
```

Установить в свой проект:

```bash
node run.mjs install --target ../my-project
# или скопировать папку Nomad-Tools в проект и выполнить из неё:
node run.mjs install
```

Что появится в проекте: скиллы в `.agents/skills/`, `.claude/skills/`, `.codex/skills/`, `.gemini/skills/`, `.cursor/skills/`, `.opencode/skills/`; MCP-сервер `nomad-tools` в `.mcp.json`, `.cursor/mcp.json`, `.gemini/settings.json`, `.codex/config.toml`, `opencode.json`, `.agents/mcp.json`, `.vscode/mcp.json`; блок «Nomad-Tools» в `AGENTS.md`.

Флаги установщика: `--target <папка>`, `--agents claude,codex`, `--external` (внешние паки скиллов, нужна сеть), `--force`, `--dry-run`, `--help`.

Установщик сохраняет чужие MCP-серверы и поля в конфигах, понимает JSONC (комментарии и висячие запятые; при перезаписи комментарии не сохраняются). Если JSON-конфиг не удаётся разобрать, установка прерывается с ошибкой, а файл не перезаписывается. Старая запись MCP с именем `toolkit` удаляется только если она указывает на `mcp/server.mjs`. `postinstall` ставит инструменты только в реальный проект-потребитель (`INIT_CWD` с собственным `package.json`); при `npm install` в самом тулките он ничего не делает.

## Команды

```bash
node run.mjs team "<задача>"        команда LLM-ролей (analyst → designer → lead → reviewer)
node run.mjs team --help            флаги: роли, модели, бюджет, файлы, отчёты
node run.mjs world                  показать факты о проекте
node run.mjs world --add "тема | факт"   добавить факт; --forget "слово", --clear
node run.mjs keys                   статус шлюзов и ключей
node run.mjs keys set kilo --stdin  записать ключ из stdin в .env (значение не выводится)
node run.mjs keys use openrouter    выбрать активный шлюз
node run.mjs keys test              проверить ключ и список доступных моделей
node run.mjs keys policy [free-only|allow-list|allow-paid] [--allow m1,m2]   политика моделей
node run.mjs provider add <имя> --url <адрес> [--free a,b] [--models a,b] [--no-key] [--key-stdin]
node run.mjs provider list          встроенные и свои шлюзы
node run.mjs install                установить скиллы и MCP в проект
node run.mjs check:models           проверить GLB-модели
node run.mjs smoke:enemies | smoke:weapons   смоук-тесты (нужен запущенный dev-сервер)
node run.mjs self-test              проверить целостность toolkit
node run.mjs sync-skills [sha|ветка] [--latest]   обновить скиллы по коммиту из skills.lock.json (--latest — взять свежий main)
```

`sync-skills` сверяет скачанное с `skills.lock.json` по sha256. Если коммит не удалось определить (нет сети или GitHub API вернул ошибку), обновление отменяется; исключение — явный `--latest`: он скачивает ветку `main` без пиннинга и не переписывает lock. При офлайне или частичной ошибке команда печатает предупреждение и выходит с ненулевым кодом.

## Ключи и свои шлюзы

Ключ можно просто вставить в чат агенту по шаблону из [`KEY-TEMPLATES.md`](KEY-TEMPLATES.md), например:

```
Сохрани мой ключ Kilo Code: <КЛЮЧ>
```

Агент сам запишет его в `.env` (файл в `.gitignore`) и не выведет в ответ. Если нужного шлюза нет в комплекте:

```
Добавь провайдера: название my-gateway, адрес https://api.example.com/v1, ключ <КЛЮЧ>, бесплатные модели model-a, model-b
```

Через CLI это `node run.mjs provider add my-gateway --url https://api.example.com/v1 --free model-a,model-b --key-stdin`. Свой шлюз — любой OpenAI-совместимый API (`/models`, `/chat/completions`); `--free` задаёт белый список бесплатных моделей, без него проходят только модели с нулевой ценой в каталоге. Для локального сервера без ключа: `node run.mjs provider add local --url http://127.0.0.1:11434/v1 --models qwen3:8b --no-key`. Пустой шаблон окружения — `.env.example`, шаблон шлюзов — `providers.example.json`.

**Политика моделей** (`MODEL_POLICY` в `.env` или `node run.mjs keys policy`):

- `free-only` — по умолчанию, проходят только бесплатные модели;
- `allow-list` — только модели из `MODEL_ALLOW_LIST` (через запятую, `*` — все);
- `allow-paid` — любые модели каталога шлюза; платные списываются с ключа этого шлюза.

Вне зависимости от политики модель проверяется перед каждым запросом по живому каталогу шлюза; модель вне политики отклоняется с подсказкой, как переключить режим.

## MCP-сервер

`mcp/server.mjs` — стандартный stdio MCP-сервер без зависимостей. Подключается автоматически установщиком (`command: node`, путь к `server.mjs`, переменные `TOOLKIT_ROOT` и `GAME_ROOT`). Инструменты:

- `project_facts` — накопленные факты о проекте (можно фильтровать по теме);
- `project_fact_add` — запомнить факт;
- `skills_list` — список скиллов с описаниями;
- `check_models` — проверка GLB-моделей;
- `self_test` — самопроверка toolkit;
- `team_run` — запустить команду LLM-ролей; код проекта уходит на выбранный шлюз (об этом печатается предупреждение), файлы с секретами и сама папка тулкита (включая её `examples/`) в контекст не попадают, а `examples/` самого проекта анализируется. Значения рядом с именами вроде `apiKey`, `password`, `token`, `client_secret` (в любом регистре) и длинные случайные литералы, включая многострочные шаблонные строки, заменяются на `[СКРЫТО]`; обычные фразы и идентификаторы вроде `level1_boss_walk_animation_clip_name` не трогаются.

## Внешние инструменты

Не входят в репозиторий и не ставятся установщиком: это отдельные программы, которые кладут рядом в рабочую папку и исключают из git (`.gitignore`).

- **Craft Anything** ([storytold/craft-anything](https://github.com/storytold/craft-anything), MIT OR Apache-2.0) — CLI `craft-anything-cli` и MCP-сервер для реверс-инжиниринга готовых сайтов, приложений и игр: разбирает продукт по скриншотам, интерфейсу, коду и файлам, помогает агенту собрать аналог и сравнить результат с оригиналом. Написан на Rust. Ставится отдельно в папку `craft-anything/`: портативная сборка из [GitHub Releases](https://github.com/storytold/craft-anything/releases) даёт только GUI-приложение (`craft-anything.exe`), а CLI собирается из исходников из свежего клона репозитория — `cargo install --path apps/craft-anything-cli` (нужны Rust 1.97+ и C-компилятор). Проверка окружения — `craft-anything-cli doctor`.

## Структура

```
run.mjs              единая точка входа
tools/install.mjs    установщик скиллов и MCP
tools/team/          команда ролей: cli, llm, roles, context, world, keys, skills
tools/checks/        self-test, check-models, smoke-enemies, smoke-weapons, toolkit.test.mjs (npm test)
mcp/server.mjs       встроенный MCP-сервер
skills/              12 геймдев-скиллов (Markdown)
skills-extra/        вендоренные скиллы (animate, MIT)
catalog/             каталог внешних паков скиллов
asset-sources/forma/ исходники моделей .forma
KEY-TEMPLATES.md     шаблоны сообщений агенту для ключей и шлюзов
providers.example.json, .env.example   пустые шаблоны (без ключей)
examples/hollow-choir/  демо-проект, на котором toolkit обкатан
```

## Пример: `examples/hollow-choir`

В репозитории лежит демо-проект — браузерный FPS на Three.js 0.160 + Vite 8 (процедурная арена, волны врагов, три оружия, дары между волнами, настройки графики). Это не часть toolkit, а полигон: на нём проверены установщик, MCP, команда ролей и проверки моделей.

```bash
cd examples/hollow-choir
npm install
npm run dev      # http://localhost:3000
npm run build
```

## Лицензия

MIT — см. [`LICENSE`](LICENSE). Сторонние компоненты: Three.js (MIT), Vite (MIT), скилл `animate` (MIT, Emil Kowalski, см. `skills-extra/animate/ATTRIBUTION.md`).
