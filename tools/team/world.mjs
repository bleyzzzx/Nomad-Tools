// Символическая модель мира проекта (SWM): факты о проекте, накопленные от прогона к прогону.
// Команда читает их перед работой и дописывает новые после прогона — простая замена continual learning.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chat } from './llm.mjs';

const MAX_FACTS = 300;
const MAX_RENDER = 6000;
const MAX_LEARN_CHARS = 48000;

export function worldFile(root) {
  return path.join(root, 'team', 'world.json');
}

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim();

export function emptyWorld() {
  return { version: 1, facts: [], updated: null };
}

export function loadWorld(root) {
  try {
    const w = JSON.parse(fs.readFileSync(worldFile(root), 'utf8'));
    if (!w || !Array.isArray(w.facts)) return emptyWorld();
    w.facts = w.facts.filter((f) => f && f.topic && f.fact);
    return w;
  } catch {
    return emptyWorld();
  }
}

export async function saveWorld(root, world) {
  world.updated = new Date().toISOString();
  await fsp.mkdir(path.dirname(worldFile(root)), { recursive: true });
  await fsp.writeFile(worldFile(root), JSON.stringify(world, null, 2) + '\n', 'utf8');
}

// Слияние новых фактов со старыми: та же тема — обновляем текст, та же пара тема+факт — только счётчик.
export function mergeFacts(world, incoming, { source = 'manual', now = new Date().toISOString() } = {}) {
  let added = 0;
  let updated = 0;
  let repeated = 0;
  for (const raw of incoming) {
    const topic = String(raw.topic || '').trim().slice(0, 80);
    const fact = String(raw.fact || '').trim().slice(0, 600);
    if (!topic || fact.length < 4) continue;
    const key = norm(topic);
    const prev = world.facts.find((f) => norm(f.topic) === key);
    if (!prev) {
      world.facts.push({ topic, fact, source, updated: now, seen: 1 });
      added++;
    } else if (norm(prev.fact) === norm(fact)) {
      prev.seen = (prev.seen || 1) + 1;
      prev.updated = now;
      repeated++;
    } else {
      if(prev.source==='manual' && source!=='manual') continue;
      prev.previous = prev.fact;
      prev.fact = fact;
      prev.source = source;
      prev.updated = now;
      prev.seen = (prev.seen || 1) + 1;
      updated++;
    }
  }
  if (world.facts.length > MAX_FACTS) {
    world.facts.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
    world.facts = world.facts.slice(0, MAX_FACTS);
  }
  return { added, updated, repeated, total: world.facts.length };
}

export function forgetFacts(world, query) {
  const q = norm(query);
  if (!q) return 0;
  const before = world.facts.length;
  world.facts = world.facts.filter((f) => !norm(`${f.topic} ${f.fact}`).includes(q));
  return before - world.facts.length;
}

// Текст для промптов: свежие и чаще подтверждённые факты — первыми, в пределах лимита символов.
export function renderWorld(world, maxChars = MAX_RENDER) {
  const facts = [...world.facts].sort(
    (a, b) =>
      (b.seen || 1) - (a.seen || 1) || String(b.updated).localeCompare(String(a.updated))
  );
  if (!facts.length) return '';
  const out = [];
  let used = 0;
  for (const f of facts) {
    if(f.source!=='manual' && Date.now()-Date.parse(f.updated)>90*86400000) continue;
    const day = String(f.updated || '').slice(0, 10);
    const line = `- [${f.topic}] ${f.fact} (${day}, подтверждений: ${f.seen || 1})`;
    if (used + line.length > maxChars) break;
    out.push(line);
    used += line.length + 1;
  }
  return out.join('\n');
}

// Разбор ответа модели: строки вида «тема | факт» (допускаются списки и маркеры).
export function parseFacts(text) {
  const facts = [];
  const seen = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
    const cut = line.indexOf('|');
    if (cut < 2) continue;
    const topic = line.slice(0, cut).replace(/^[#*\s]+|[#*\s]+$/g, '').trim();
    const fact = line.slice(cut + 1).trim();
    if (!topic || fact.length < 8 || topic.length > 80) continue;
    const key = norm(topic) + '|' + norm(fact);
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({ topic, fact });
  }
  return facts.slice(0, 16);
}

const ARCHIVIST = {
  system:
    'Ты архивариус команды разработчиков. Ведёшь символическую модель мира проекта: долгоживущие факты, ' +
    'которые пригодятся в следующих задачах. Не пересказывай задачу и не пиши советы. Пиши по-русски.',
  build: (material) =>
    'Ниже отчёты последнего прогона команды. Выдели до 10 новых фактов о проекте, которые останутся верными и в следующих задачах: ' +
    'архитектура и где что лежит, принятые решения и почему, команды сборки и проверок, известные ограничения и баги, ' +
    'соглашения по коду и ассетам. Не включай то, что верно только для этой задачи, оценки и мнения.\n\n' +
    'Формат ответа — только строки «тема | факт», без заголовков и пояснений. Тема короткая (2-4 слова), факт — одно предложение с конкретикой:\n' +
    'пути | Модели врагов лежат в public/models/*.glb и грузятся через src/entities/models.js\n' +
    'проверки | npm run build — обязательная проверка перед сдачей\n\n' +
    `Отчёты:\n${material}`,
};

export async function extractFacts(material, models, runtime={}) {
  const res = await chat({
    messages: [
      { role: 'system', content: ARCHIVIST.system },
      { role: 'user', content: ARCHIVIST.build(String(material).slice(0, MAX_LEARN_CHARS)) },
    ],
    models,
    ...runtime, role:'archivist', maxTokens: 1200,
    temperature: 0.2,
  });
  return { facts: parseFacts(res.text), model: res.model };
}

// Обучение после прогона: извлечь факты из отчётов и влить в модель мира проекта.
export async function learnFromReports(root, reports, { models, runtime, source = 'team', log = () => {} } = {}) {
  const material = Object.entries(reports)
    .filter(([, text]) => text)
    .map(([name, text]) => `### ${name}\n${text}`)
    .join('\n\n');
  if (material.length < 40) return { added: 0, updated: 0, repeated: 0, total: loadWorld(root).facts.length, skipped: true };
  try {
    const { facts, model } = await extractFacts(material, models, runtime);
    if (!facts.length) return { added: 0, updated: 0, repeated: 0, total: loadWorld(root).facts.length, model };
    const world = loadWorld(root);
    const stats = mergeFacts(world, facts, { source });
    await saveWorld(root, world);
    log(`  ✓ модель мира — ${model}: +${stats.added} новых, ${stats.updated} обновлено, ${stats.repeated} повторено (всего ${stats.total})`);
    return { ...stats, model };
  } catch (err) {
    log(`  ✗ модель мира не обновилась: ${err.message}`);
    return { added: 0, updated: 0, repeated: 0, total: loadWorld(root).facts.length, error: err.message };
  }
}

function parseCli(argv) {
  const opts = { game: null, lines: [], clear: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--game' || a === '-g') opts.game = argv[++i];
    else if (a === '--add' || a === '-a') opts.lines.push(argv[++i] || '');
    else if (a === '--forget') opts.lines.push({ forget: argv[++i] || '' });
    else if (a === '--clear') opts.clear = true;
  }
  return opts;
}

const HELP = `Модель мира проекта — факты, которые команда накапливает от прогона к прогону.

Использование:
  node run.mjs world                      показать накопленные факты
  node run.mjs world --add "тема | факт"  добавить факт вручную (можно несколько раз)
  node run.mjs world --forget "слово"     удалить факты, где встречается слово
  node run.mjs world --clear              очистить модель мира
  -g, --game <dir>                        папка проекта (по умолчанию как у команды)

Хранится в <проект>/team/world.json. Команда читает файл перед прогоном и дописывает факты после.`;

export async function runWorld(argv) {
  const { resolveRoot } = await import('./cli.mjs');
  const opts = parseCli(argv);
  if (opts.help) {
    console.log(HELP);
    return;
  }
  const root = resolveRoot(opts.game);
  const world = loadWorld(root);
  if (opts.clear) {
    world.facts = [];
    await saveWorld(root, world);
    console.log(`Модель мира очищена: ${worldFile(root)}`);
    return;
  }
  let changed = false;
  for (const item of opts.lines) {
    if (typeof item === 'object') {
      const n = forgetFacts(world, item.forget);
      console.log(`Удалено фактов: ${n}`);
      changed = changed || n > 0;
    } else {
      const parsed = parseFacts(item);
      if (!parsed.length) {
        console.error(`Не понял факт: «${item}». Нужен формат «тема | факт».`);
        process.exitCode = 1;
        continue;
      }
      const s = mergeFacts(world, parsed, { source: 'manual' });
      console.log(`Добавлено: ${s.added}, обновлено: ${s.updated}, всего: ${s.total}`);
      changed = true;
    }
  }
  if (changed) await saveWorld(root, world);
  const text = renderWorld(world, 1000000);
  console.log(`Модель мира: ${root} (${world.facts.length} фактов, файл ${worldFile(root)})`);
  console.log(text || '  (пусто — заполнится после первого прогона команды)');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runWorld(process.argv.slice(2)).catch((err) => {
    console.error(`Ошибка: ${err.message}`);
    process.exitCode = 1;
  });
}
