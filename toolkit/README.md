# hugging-antichrist-toolkit

Переносимый набор инструментов, выросший из проекта «Hugging Antichrist»: команда LLM-ролей для разработки игр, проверки GLB-моделей и смоук-тесты игровых сущностей. Папка самодостаточна — её можно скопировать в другой проект целиком.

## Что внутри

| Путь | Что это |
|---|---|
| `run.mjs` | единая точка входа для всех команд |
| `tools/team/` | конвейер из четырёх ролей: `cli.mjs`, `llm.mjs` (шлюзы Kilo/OpenRouter, запрет платных моделей), `roles.mjs` (брифы), `skills.mjs` (скиллы), `context.mjs` (сбор кода проекта), `world.mjs` (модель мира проекта) |
| `tools/checks/` | `check-models.mjs` (GLB: меши, треугольники, габариты), `smoke-enemies.mjs`, `smoke-weapons.mjs`, `self-test.mjs` |
| `skills/` | 12 markdown-скиллов геймдева (fps-shooter, game-feel, level-design, threejs-*, performance и др.) |
| `skills-extra/` | дополнительные вендоренные скиллы (animate от Emil Kowalski, MIT) |
| `mcp/server.mjs` | встроенный MCP-сервер (stdio, без зависимостей): факты проекта, скиллы, проверки, запуск команды ролей |
| `tools/install.mjs` | установщик: раскладывает скиллы и MCP-конфиги по агентам, дописывает блок в `AGENTS.md` |
| `catalog/external.json` | каталог необязательных внешних паков скиллов для `install --external` |
| `asset-sources/forma/` | исходники моделей `.forma` — **компилятор forma в комплект не входит** |
| `.env.example` | шаблон ключей и переменных (пустые значения) |
| `KEY-TEMPLATES.md` | готовые сообщения агенту в чат: «вот ключ», «вот свой шлюз и адрес» |
| `providers.example.json` | шаблон своих OpenAI-совместимых шлюзов (адрес, бесплатные модели) |
| `tools/team/keys.mjs` | команды `keys` и `provider`: записать ключ без вывода, добавить шлюз с адресом |

## Установка

Скопируй `toolkit/` в корень проекта и выполни в его папке:

```bash
npm install          # сам вызовет postinstall → установит скиллы, MCP и AGENTS.md
cp toolkit/.env.example toolkit/.env   # вписать ключ
node toolkit/run.mjs self-test
```

Или явно: `node run.mjs install` (из `toolkit/`). Установщик создаёт:

- скиллы во всех папках агентов: `.agents/skills/`, `.claude/skills/`, `.codex/skills/`, `.gemini/skills/`, `.cursor/skills/`, `.opencode/skills/`;
- MCP-сервер `toolkit` в `.mcp.json`, `.cursor/mcp.json`, `.gemini/settings.json`, `.codex/config.toml`, `opencode.json`, `.agents/mcp.json`, `.vscode/mcp.json`;
- блок «toolkit» в `AGENTS.md` и `.agents/skills-lock.json`.

Флаги: `--target <папка>`, `--agents claude,codex`, `--external` (внешние паки из каталога, нужна сеть), `--force`, `--dry-run`. Повторный запуск идемпотентен. Внешние MCP-плагины (например, Context Mode) в комплект не входят: их ставят отдельно, а встроенный `toolkit` MCP уже закрывает память проекта, скиллы и проверки.

## Ключи и свои провайдеры

Человек может просто вставить ключ в чат агенту по шаблону из `KEY-TEMPLATES.md` — агент запишет его сам:

```bash
node run.mjs keys set kilo --stdin        # ключ из stdin → toolkit/.env, значение не печатается
node run.mjs keys use openrouter          # выбрать активный шлюз
node run.mjs keys test                    # проверить ключ и список бесплатных моделей
node run.mjs provider add my-gw --url https://api.example.com/v1 --free model-a,model-b --key-stdin
node run.mjs provider add local --url http://127.0.0.1:11434/v1 --models qwen3:8b --no-key
node run.mjs provider list                # встроенные kilo/openrouter и свои из providers.json
```

Свой шлюз — любой OpenAI-совместимый API (`/models`, `/chat/completions`). `--free` задаёт белый список бесплатных моделей; без него проходят только модели с нулевой ценой в каталоге. `providers.json` и `.env` в `.gitignore`.

## Команда ролей

```bash
node run.mjs team "доведи боевую систему до сочного ощущения"
node run.mjs team --setup            # проверить ключ, показать бесплатные модели, обновить скиллы
node run.mjs team --roles analyst,designer "разбери баланс волн"
```

Пайплайн: аналитик и гейм-дизайнер параллельно → техлид собирает план → ревьюер проверяет. Отчёты пишутся в `<игра>/team/reports/<дата>/`: `01-analyst.md`, `02-designer.md`, `plan.md`, `review.md`, `meta.json`.

### Модель мира проекта

Команда помнит факты от прогона к прогону: перед работой каждая роль получает накопленные факты, а после прогона архивариус (бесплатная модель) вытаскивает из отчётов новые и вливает в `<проект>/team/world.json`. Та же тема — обновляется, тот же факт — растёт счётчик подтверждений. Контекст кода при этом пересобирается заново, так что устаревшие факты вытесняются свежими.

```bash
node run.mjs world                        # что уже накоплено
node run.mjs world --add "пути | модели лежат в public/models и грузятся из src/entities/models.js"
node run.mjs world --forget "старое слово" # удалить факты с этим словом
node run.mjs world --clear                # очистить
node run.mjs team --no-world "задача"     # прогон без чтения и обучения
```

Формат ответа архивариуса и разбор — `parseFacts` в `tools/team/world.mjs`; факты, где что-то расходится с кодом, модель обязана перепроверять по коду (это сказано в промпте).

**Платные модели запрещены.** Перед каждым запросом модель сверяется с живым каталогом шлюза (`llm.mjs`, `assertFreeModel`); при платной модели запуск падает.

Ключи: `KILO_API_KEY` (или `JWT_TOKEN_2`) для Kilo, `OPENROUTER_API_KEY` для OpenRouter, `TEAM_PROVIDER=kilo|openrouter`. Читаются из окружения или `.env` рядом с `package.json`, никуда не выводятся.

## Проверки

```bash
node run.mjs check:models                  # читает <GAME_DIR>/public/models/*.glb
node run.mjs smoke:enemies                 # нужен запущенный dev-сервер игры
node run.mjs smoke:weapons
node run.mjs self-test
```

## Пути

Инструменты не привязаны к этой игре:

| Переменная | По умолчанию | Для чего |
|---|---|---|
| `GAME_ROOT` / `--game <dir>` | родительская папка toolkit, иначе cwd | папка игры для команды ролей |
| `GAME_DIR` | родительская папка toolkit | папка игры для проверок и смоук-тестов |
| `GAME_MODELS_DIR` | `<GAME_DIR>/public/models` | где лежат GLB |
| `GAME_URL` | `http://127.0.0.1:3000` | dev-сервер, с которого смоук-тесты грузят модели |

Пример, когда toolkit лежит отдельно от игры:

```bash
GAME_DIR=C:/games/my-game GAME_URL=http://127.0.0.1:3000 node run.mjs smoke:enemies
```

## Чего в комплекте нет

- **Компилятор forma** — `.forma` в `asset-sources/forma/` только как исходники; ставить отдельно от [wrong-nebula/forma](https://github.com/wrong-nebula/forma).
- **Blender / `bpy`** — для новых моделей ставится отдельно (`pip install bpy`).
- **Смоук-тесты ожидают структуру игры** `src/entities/models.js`, `src/entities/enemies.js`, `src/entities/weapons.js` с тем же API; для другой игры правьте заглушки в `tools/checks/smoke-*.mjs`.
