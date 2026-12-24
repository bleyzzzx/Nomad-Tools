#!/usr/bin/env node
// Управление ключами и провайдерами toolkit.
// Ключи пишутся только в toolkit/.env (или TOOLKIT_ENV_FILE) и никогда не печатаются в вывод.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  TOOLKIT_DIR,
  apiKey,
  envFilePath,
  freeModelIds,
  listProviders,
  modelAllowList,
  modelPolicy,
  pickModels,
  providerName,
  providersFilePath,
} from './llm.mjs';

const HELP = `Ключи и провайдеры toolkit (значения ключей никогда не выводятся)

  node run.mjs keys                       статус: провайдеры, наличие ключей, активный шлюз
  node run.mjs keys set <шлюз> --stdin    записать ключ из stdin в .env (или --key <значение>)
  node run.mjs keys set <шлюз> --key ...  то же, но ключ в командной строке (менее приватно)
  node run.mjs keys use <шлюз>            сделать шлюз активным (TEAM_PROVIDER в .env)
  node run.mjs keys test [шлюз]           проверить ключ и показать доступные модели
  node run.mjs keys policy                показать политику моделей (free-only / allow-list / allow-paid)
  node run.mjs keys policy free-only      только бесплатные модели (по умолчанию)
  node run.mjs keys policy allow-list --allow m1,m2   только выбранные модели
  node run.mjs keys policy allow-paid     разрешить любые модели каталога (оплата по ключу шлюза)

  node run.mjs provider list              все шлюзы: встроенные (kilo, openrouter) и свои из providers.json
  node run.mjs provider add <имя> --url <адрес> [флаги]
  node run.mjs provider remove <имя>

Флаги provider add:
  --url <base>        адрес OpenAI-совместимого API, например https://api.example.com/v1
  --title "<имя>"     человекочитаемое название
  --key-var <ENV>     имя переменной ключа в .env (по умолчанию <ИМЯ>_API_KEY)
  --free <a,b>        явный белый список бесплатных моделей (строгий запрет платных)
  --models <a,b>      если у шлюза нет /models: считать эти модели каталогом
  --no-key            шлюз без ключа (локальный сервер, например http://127.0.0.1:11434/v1)
  --key-stdin         сразу взять ключ из stdin и записать в .env
  --key <значение>    то же, но ключ в командной строке

Где хранится: ${path.join(TOOLKIT_DIR, '.env')} (в .gitignore) и ${path.join(TOOLKIT_DIR, 'providers.json')} (в .gitignore)
Шаблон сообщения агенту: toolkit/KEY-TEMPLATES.md`;

function parse(argv) {
  const opts = { _: [], url: null, title: null, keyVar: null, free: [], models: [], allow: [], noKey: false, keyStdin: false, key: null, stdin: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--url' || a === '-u') opts.url = argv[++i];
    else if (a === '--title') opts.title = argv[++i];
    else if (a === '--key-var') opts.keyVar = argv[++i];
    else if (a === '--free') opts.free = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--allow') opts.allow = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--models' || a === '--static') opts.models = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--no-key') opts.noKey = true;
    else if (a === '--stdin') opts.stdin = true;
    else if (a === '--key-stdin') opts.keyStdin = true;
    else if (a === '--key') opts.key = argv[++i];
    else opts._.push(a);
  }
  return opts;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    if (process.stdin.isTTY) {
      reject(new Error('Нет данных в stdin. Передай ключ через pipe: echo "<ключ>" | node run.mjs keys set kilo --stdin'));
      return;
    }
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => (data += d));
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

function cleanSecret(raw) {
  const value = String(raw ?? '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  const unquoted = value.replace(/^(['"])(.*)\1$/, '$2').trim();
  if (!unquoted) throw new Error('Пустой ключ — ничего не записано.');
  if (/\s/.test(unquoted)) throw new Error('Ключ содержит пробел — проверь, что скопирован только ключ.');
  return unquoted;
}

function setEnvValue(key, value) {
  const file = envFilePath();
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const safe = /[\s#"'`]/.test(value) ? `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : value;
  const re = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=`);
  let replaced = false;
  const out = lines.map((line) => {
    if (!replaced && re.test(line)) {
      replaced = true;
      return `${key}=${safe}`;
    }
    return line;
  });
  if (!replaced) {
    while (out.length && out[out.length - 1] === '') out.pop();
    out.push(`${key}=${safe}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out.join('\n') + '\n', 'utf8');
  process.env[key] = value;
}

function keyPresent(envNames) {
  return (envNames || []).find((n) => process.env[n]) || null;
}

function printStatus() {
  const providers = listProviders();
  const active = (process.env.TEAM_PROVIDER || 'kilo').toLowerCase();
  const file = envFilePath();
  console.log(`toolkit: ${TOOLKIT_DIR}`);
  console.log(`Активный шлюз: ${active}`);
  let policyLine = process.env.MODEL_POLICY || 'free-only';
  if (policyLine === 'allow-list') policyLine += ` (${modelAllowList().join(', ') || 'список пуст'})`;
  console.log(`Политика моделей: ${policyLine}`);
  console.log(`.env: ${file} ${fs.existsSync(file) ? '(есть)' : '(нет, создастся при записи ключа)'}`);
  console.log(`providers.json: ${providersFilePath()} ${fs.existsSync(providersFilePath()) ? '(есть)' : '(нет своих шлюзов)'}`);
  console.log('Шлюзы:');
  for (const p of providers) {
    const found = keyPresent(p.tokenEnv);
    const mark = p.name === active ? '*' : ' ';
    const key = p.keyOptional ? 'ключ не нужен' : found ? `ключ задан (${found})` : `ключа нет (${p.tokenEnv.join(' / ')})`;
    console.log(` ${mark} ${p.name} — ${p.title} — ${p.base} — ${key}${p.custom ? ' [свой]' : ''}`);
  }
  console.log('Записать ключ: node run.mjs keys set <шлюз> --stdin');
}

function getProviderOrThrow(name) {
  const list = listProviders();
  const p = list.find((x) => x.name === name);
  if (!p) {
    throw new Error(`Шлюз «${name}» не найден. Есть: ${list.map((x) => x.name).join(', ')}. Добавить свой: node run.mjs provider add ${name} --url <адрес>`);
  }
  return p;
}

function readProvidersJson() {
  const file = providersFilePath();
  if (!fs.existsSync(file)) return { providers: {} };
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  json.providers = json.providers || {};
  return json;
}

function writeProvidersJson(json) {
  const file = providersFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n', 'utf8');
}

async function cmdSet(args, opts) {
  const name = String(args[0] || process.env.TEAM_PROVIDER || 'kilo').toLowerCase();
  const p = getProviderOrThrow(name);
  const envName = opts.keyVar || p.tokenEnv[0];
  if (!envName) throw new Error(`У шлюза «${name}» нет переменной ключа — он работает без ключа.`);
  let raw = opts.key;
  if (raw === null) {
    if (!opts.stdin && !opts.keyStdin) {
      if (process.stdin.isTTY) throw new Error('Укажи --stdin (передать ключ через pipe) или --key <значение>.');
    }
    raw = await readStdin();
  }
  const value = cleanSecret(raw);
  setEnvValue(envName, value);
  console.log(`Ключ записан: ${p.title} → ${envName} в ${envFilePath()} (значение не выводится).`);
  if ((process.env.TEAM_PROVIDER || 'kilo').toLowerCase() !== name && p.tokenEnv.every((n) => keyPresent([n]))) {
    console.log(`Активный шлюз: ${(process.env.TEAM_PROVIDER || 'kilo').toLowerCase()}. Переключить: node run.mjs keys use ${name}`);
  }
}

function cmdUse(args) {
  const name = String(args[0] || '').toLowerCase();
  if (!name) throw new Error('Укажи шлюз: node run.mjs keys use <шлюз>');
  getProviderOrThrow(name);
  setEnvValue('TEAM_PROVIDER', name);
  console.log(`Активный шлюз: ${name}.`);
}

async function cmdTest(args) {
  const name = args[0] ? String(args[0]).toLowerCase() : null;
  if (name) process.env.TEAM_PROVIDER = name;
  const active = providerName();
  apiKey();
  const policy = modelPolicy();
  const picked = await pickModels(3);
  if (policy === 'free-only') {
    const free = await freeModelIds();
    console.log(`Шлюз ${active}: ключ найден, политика free-only, бесплатных моделей: ${free.length}`);
  } else if (policy === 'allow-list') {
    console.log(`Шлюз ${active}: ключ найден, политика allow-list, разрешено: ${modelAllowList().join(', ') || '(пусто)'}`);
  } else {
    console.log(`Шлюз ${active}: ключ найден, политика allow-paid (доступны все модели каталога)`);
  }
  console.log(`Модели команды: ${picked.join(', ')}`);
}

function cmdPolicy(args, opts) {
  const value = String(args[0] || '').toLowerCase();
  if (!value) {
    console.log(`Политика моделей: ${modelPolicy()}`);
    if (modelPolicy() === 'allow-list') console.log(`Разрешённые модели: ${modelAllowList().join(', ') || '(пусто)'}`);
    return;
  }
  if (!['free-only', 'allow-list', 'allow-paid'].includes(value)) {
    throw new Error('Политика: free-only | allow-list | allow-paid');
  }
  setEnvValue('MODEL_POLICY', value);
  if (opts.allow.length) {
    setEnvValue('MODEL_ALLOW_LIST', opts.allow.join(','));
  } else if (value === 'allow-list' && !modelAllowList().length) {
    console.log('Внимание: MODEL_ALLOW_LIST пуст. Добавь модели: node run.mjs keys policy allow-list --allow model-a,model-b');
  }
  console.log(`Политика моделей: ${value}${value === 'allow-list' ? ` (разрешено: ${(opts.allow.length ? opts.allow : modelAllowList()).join(', ') || 'пусто'})` : ''}`);
}

async function cmdAdd(args, opts) {
  const name = String(args[0] || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new Error('Имя шлюза: латиница, цифры, - и _ (например my-gateway).');
  if (!opts.url || !/^https?:\/\//i.test(opts.url)) throw new Error('Укажи адрес API: --url https://host/v1');
  const base = opts.url.replace(/\/+$/, '');
  const keyVar = opts.keyVar || `${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;
  const entry = {
    title: opts.title || name,
    base,
    tokenEnv: opts.noKey ? [] : [keyVar],
    keyOptional: Boolean(opts.noKey),
  };
  if (opts.free.length) entry.freeModels = opts.free;
  if (opts.models.length) entry.staticModels = opts.models;
  const json = readProvidersJson();
  json.providers[name] = entry;
  writeProvidersJson(json);

  console.log(`Шлюз «${name}» сохранён в ${providersFilePath()}:`);
  console.log(`  адрес: ${base}`);
  console.log(`  ключ: ${opts.noKey ? 'не нужен' : keyVar}`);
  if (opts.free.length) console.log(`  бесплатные модели (белый список): ${opts.free.join(', ')}`);
  if (opts.models.length) console.log(`  каталог без /models: ${opts.models.join(', ')}`);

  if (!opts.noKey) {
    let raw = opts.key;
    if (raw === null && (opts.keyStdin || opts.stdin || !process.stdin.isTTY)) raw = await readStdin();
    if (raw !== null && String(raw).trim() !== '') {
      setEnvValue(keyVar, cleanSecret(raw));
      console.log(`Ключ записан в ${envFilePath()} → ${keyVar} (значение не выводится).`);
    } else {
      console.log(`Ключ не передан. Записать позже: echo "<ключ>" | node run.mjs keys set ${name} --stdin`);
    }
  }
  console.log(`Активировать: node run.mjs keys use ${name}`);
  console.log(`Проверить:    node run.mjs keys test ${name}`);
}

function cmdRemove(args) {
  const name = String(args[0] || '').toLowerCase();
  if (!name) throw new Error('Укажи имя шлюза: node run.mjs provider remove <имя>');
  const json = readProvidersJson();
  if (!json.providers[name]) throw new Error(`Свой шлюз «${name}» не найден в providers.json.`);
  delete json.providers[name];
  writeProvidersJson(json);
  console.log(`Шлюз «${name}» удалён из providers.json (ключ в .env остался, удали его вручную при желании).`);
}

export async function runKeys(argv) {
  const opts = parse(argv);
  const [sub, ...rest] = opts._;
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  try {
    if (!sub || sub === 'status') {
      printStatus();
      return 0;
    }
    if (sub === 'set' || sub === 'add') {
      await cmdSet(rest, opts);
      return 0;
    }
    if (sub === 'use' || sub === 'switch') {
      cmdUse(rest);
      return 0;
    }
    if (sub === 'test' || sub === 'check') {
      await cmdTest(rest);
      return 0;
    }
    if (sub === 'policy') {
      cmdPolicy(rest, opts);
      return 0;
    }
    if (sub === 'list' || sub === 'providers') {
      printStatus();
      return 0;
    }
    if (sub === 'template' || sub === 'templates') {
      const tpl = path.join(TOOLKIT_DIR, 'KEY-TEMPLATES.md');
      if (fs.existsSync(tpl)) console.log(fs.readFileSync(tpl, 'utf8'));
      else console.log('Файл KEY-TEMPLATES.md не найден.');
      return 0;
    }
    console.error(`Неизвестная подкоманда keys: ${sub}\n`);
    console.log(HELP);
    return 1;
  } catch (err) {
    console.error(`Ошибка: ${err.message}`);
    return 1;
  }
}

export async function runProvider(argv) {
  const opts = parse(argv);
  const [sub, ...rest] = opts._;
  if (opts.help || !sub) {
    console.log(HELP);
    return 0;
  }
  try {
    if (sub === 'list' || sub === 'status') {
      printStatus();
      return 0;
    }
    if (sub === 'add') {
      await cmdAdd(rest, opts);
      return 0;
    }
    if (sub === 'remove' || sub === 'rm') {
      cmdRemove(rest);
      return 0;
    }
    if (sub === 'test') {
      await cmdTest(rest);
      return 0;
    }
    console.error(`Неизвестная подкоманда provider: ${sub}\n`);
    console.log(HELP);
    return 1;
  } catch (err) {
    console.error(`Ошибка: ${err.message}`);
    return 1;
  }
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const idx = process.argv.indexOf('provider');
  const fn = idx >= 0 ? () => runProvider(process.argv.slice(idx + 1)) : () => runKeys(process.argv.slice(2));
  fn().then((code) => (process.exitCode = code));
}
