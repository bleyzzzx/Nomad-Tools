# Шаблоны: как передать ключи агенту в чат

Скопируй подходящий блок в чат агенту и вставь свой ключ вместо `<КЛЮЧ>`.
Команды ниже выполняются из папки Nomad-Tools; если toolkit лежит в проекте как `toolkit/`,
замени `node run.mjs` на `node toolkit/run.mjs`.
Агент запишет ключ в `.env` Nomad-Tools (файл в `.gitignore`) и не выведет его в ответ.
В репозиторий, `AGENTS.md` и отчёты ключи не попадают.

## 1. Kilo Code (есть в комплекте, по умолчанию)

```
Сохрани мой ключ Kilo Code: <КЛЮЧ>
```

Агент выполнит:
```bash
node run.mjs keys set kilo --stdin <<'EOF'
<КЛЮЧ>
EOF
```

## 2. OpenRouter (есть в комплекте)

```
Сохрани ключ OpenRouter и сделай его активным: <КЛЮЧ>
```

Агент выполнит `keys set openrouter --stdin`, затем `keys use openrouter`.

## 3. Свой шлюз с адресом API (OpenAI-совместимый, если встроенных нет)

```
Добавь провайдера для нейронок:
название: my-gateway
адрес API: https://api.example.com/v1
ключ: <КЛЮЧ>
бесплатные модели: model-a, model-b
```

Агент выполнит:
```bash
node run.mjs provider add my-gateway --url https://api.example.com/v1 --free model-a,model-b --key-stdin <<'EOF'
<КЛЮЧ>
EOF
node run.mjs keys use my-gateway
node run.mjs keys test my-gateway
```

Если у шлюза нет адреса `/models` (список моделей), вместо `--free` попроси агента указать `--models model-a,model-b`.

## 4. Локальный сервер без ключа (Ollama, LM Studio и т.п.)

```
Добавь локального провайдера: название local, адрес http://127.0.0.1:11434/v1, без ключа, модель qwen3:8b
```

Команда:
```bash
node run.mjs provider add local --url http://127.0.0.1:11434/v1 --models qwen3:8b --no-key
node run.mjs keys use local
```

## 5. Без ключа в чате: заполнить вручную

Скопируй `.env.example` → `.env` в папке Nomad-Tools и впиши ключ в строку `KILO_API_KEY=` или `OPENROUTER_API_KEY=`.

## Проверка и статус

```bash
node run.mjs keys            # какие шлюзы есть, где ключ задан (без значений)
node run.mjs keys test       # проверить ключ активного шлюза и бесплатные модели
node run.mjs provider list   # встроенные и свои шлюзы
```

## Правила для агента

- Ключ из чата — только в `.env` Nomad-Tools через `keys set <шлюз> --stdin` (или `provider add ... --key-stdin`).
- Не печатать ключ в ответах, логах, отчётах, `AGENTS.md`, `team/world.json` и не коммитить его.
- Политика моделей: по умолчанию `free-only` (только бесплатные). Переключить: `node run.mjs keys policy allow-list --allow model-a,model-b` (выборочно) или `node run.mjs keys policy allow-paid` (разрешить платные — списываются с ключа шлюза). Для своего шлюза без цен в каталоге укажи `--free` (белый список) или `--models`.
- Адрес API меняется командой `provider add <имя> --url <новый адрес>` (перезаписывает запись) или `provider remove <имя>`.
