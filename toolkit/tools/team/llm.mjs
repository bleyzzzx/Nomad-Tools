// Единый клиент для шлюзов: Kilo Code (по умолчанию), OpenRouter и своих OpenAI-совместимых
// провайдеров из toolkit/providers.json. Строгий запрет платных моделей: перед КАЖДЫМ запросом
// модель сверяется с живым каталогом шлюза (или явным списком бесплатных моделей провайдера).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOLKIT_DIR = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

export function envFilePath() {
  return process.env.TOOLKIT_ENV_FILE ? path.resolve(process.env.TOOLKIT_ENV_FILE) : path.join(TOOLKIT_DIR, '.env');
}

export function providersFilePath() {
  return process.env.TOOLKIT_PROVIDERS_FILE ? path.resolve(process.env.TOOLKIT_PROVIDERS_FILE) : path.join(TOOLKIT_DIR, 'providers.json');
}

// Минимальный загрузчик .env: значения попадают только в process.env, никуда не печатаются.
export function loadEnv() {
  const file = envFilePath();
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnv();

function zeroPricing(m) {
  const p = m.pricing || {};
  const fields = ['prompt', 'completion', 'request', 'image', 'web_search', 'internal_reasoning'];
  let seen = 0;
  for (const f of fields) {
    const v = p[f];
    if (v === undefined || v === null || v === '') continue;
    seen++;
    if (Number(v) !== 0) return false;
  }
  return seen > 0;
}

const BUILTIN = {
  kilo: {
    title: 'Kilo Code',
    base: 'https://kilocode.ai/api/openrouter',
    tokenEnv: ['KILO_API_KEY', 'JWT_TOKEN_2'],
    // Kilo отдаёт 1M контекста — команда может читать проект целиком.
    preferred: [
      'kilo-auto/free',
      'nvidia/nemotron-3-ultra-550b-a55b:free',
      'baidu/ernie-5.5-flash-preview:free',
      'nvidia/nemotron-3.5-lightning:free',
      'particle-ai/particle-1:free',
      'nvidia/nemotron-3.5-super-vl:free',
      'openrouter/free',
    ],
    isFree(m) {
      return m.isFree === true;
    },
  },
  openrouter: {
    title: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
    tokenEnv: ['OPENROUTER_API_KEY'],
    preferred: [
      'nvidia/nemotron-3.5-lightning:free',
      'baidu/ernie-5.5-flash-preview:free',
      'nvidia/nemotron-3-ultra-550b-a55b:free',
      'google/gemma-4-31b-it:free',
      'openrouter/free',
    ],
    isFree(m) {
      return zeroPricing(m);
    },
  },
};

function envVarFor(name) {
  return `${String(name).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;
}

function normalizeCustom(name, c) {
  const base = String(c.base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new Error(`Провайдер «${name}»: укажи адрес API (base) вида https://host/v1 в providers.json.`);
  const rawEnv = c.tokenEnv ?? c.keyEnv;
  const tokenEnv = Array.isArray(rawEnv) ? rawEnv : rawEnv ? [rawEnv] : [envVarFor(name)];
  const freeModels = Array.isArray(c.freeModels) ? c.freeModels : [];
  const staticModels = Array.isArray(c.staticModels) ? c.staticModels : [];
  const free = new Set(freeModels);
  return {
    title: c.title || name,
    base,
    tokenEnv,
    keyOptional: Boolean(c.keyOptional) || tokenEnv.length === 0,
    preferred: [...(c.preferred || []), ...freeModels, ...staticModels].filter((v, i, a) => v && a.indexOf(v) === i),
    staticModels,
    custom: true,
    isFree(m) {
      if (m.isFree === true) return true;
      if (free.size) return free.has(m.id);
      if (staticModels.length) return staticModels.includes(m.id);
      return zeroPricing(m);
    },
  };
}

export function listProviders() {
  const out = [];
  for (const [name, p] of Object.entries(BUILTIN)) {
    out.push({ name, title: p.title, base: p.base, tokenEnv: p.tokenEnv, keyOptional: false, custom: false });
  }
  const file = providersFilePath();
  if (fs.existsSync(file)) {
    let json;
    try {
      json = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      throw new Error(`Не удалось прочитать ${path.basename(file)}: ${err.message}`);
    }
    for (const [name, raw] of Object.entries(json.providers || {})) {
      if (BUILTIN[name]) continue;
      const p = normalizeCustom(name, raw || {});
      out.push({ name, title: p.title, base: p.base, tokenEnv: p.tokenEnv, keyOptional: p.keyOptional, custom: true });
    }
  }
  return out;
}

export function providerName() {
  const name = (process.env.TEAM_PROVIDER || 'kilo').toLowerCase();
  const known = listProviders().map((p) => p.name);
  if (!known.includes(name)) {
    throw new Error(`Неизвестный провайдер: ${name}. Доступны: ${known.join(', ')}. Добавить свой: node run.mjs provider add <имя> --url <адрес>`);
  }
  return name;
}

export function provider() {
  const name = providerName();
  if (BUILTIN[name]) return BUILTIN[name];
  const json = JSON.parse(fs.readFileSync(providersFilePath(), 'utf8'));
  return normalizeCustom(name, json.providers[name]);
}

export function apiKey() {
  const p = provider();
  for (const env of p.tokenEnv || []) {
    const v = process.env[env];
    if (v) return v;
  }
  if (p.keyOptional) return '';
  throw new Error(
    `Нет ключа для ${p.title}. Нужен один из: ${p.tokenEnv.join(', ')} (окружение или .env). ` +
      `Записать: node run.mjs keys set ${providerName()} --stdin`
  );
}

function headers(extra = {}) {
  const p = provider();
  const key = apiKey();
  const h = { 'user-agent': 'mlai-dev-team', ...extra };
  if (key) h.Authorization = `Bearer ${key}`;
  if (providerName() === 'openrouter') {
    h['HTTP-Referer'] = 'https://code.ml.ai';
    h['X-Title'] = 'mlai-dev-team';
  }
  return h;
}

const cache = new Map();

export async function catalog() {
  const key = providerName();
  if (cache.has(key)) return cache.get(key);
  const p = provider();
  let list;
  if (p.staticModels && p.staticModels.length) {
    list = p.staticModels.map((id) => ({ id, isFree: true }));
  } else {
    const res = await fetch(`${p.base}/models`, { headers: headers() });
    if (!res.ok) throw new Error(`Каталог ${p.title}: HTTP ${res.status} (${p.base}/models)`);
    const json = await res.json();
    list = json.data || [];
  }
  cache.set(key, list);
  return list;
}

export async function freeModels() {
  const list = await catalog();
  return list.filter((m) => provider().isFree(m));
}

export async function freeModelIds() {
  return (await freeModels()).map((m) => m.id);
}

// Падает, если модель платная. Цена берётся из живого каталога шлюза или списка freeModels.
export async function assertFreeModel(model) {
  const p = provider();
  const found = (await catalog()).find((m) => m.id === model);
  if (!found) throw new Error(`Модель «${model}» не найдена в каталоге ${p.title}.`);
  if (!p.isFree(found)) {
    const price = found.pricing || {};
    throw new Error(
      `СТРОГИЙ ЗАПРЕТ: «${model}» платная в ${p.title} ` +
        `(prompt=${price.prompt}, completion=${price.completion}). Разрешены только бесплатные модели.`
    );
  }
  return model;
}

export async function pickModels(count = 3, requested = []) {
  const free = new Set(await freeModelIds());
  const out = [];
  for (const m of requested) {
    if (!free.has(m)) {
      throw new Error(
        `СТРОГИЙ ЗАПРЕТ: «${m}» не входит в бесплатный список ${provider().title}. ` +
          `Доступно: ${[...free].join(', ')}`
      );
    }
    if (!out.includes(m)) out.push(m);
  }
  for (const m of provider().preferred) {
    if (out.length >= count) break;
    if (free.has(m) && !out.includes(m)) out.push(m);
  }
  for (const m of free) {
    if (out.length >= count) break;
    if (!out.includes(m)) out.push(m);
  }
  if (!out.length) throw new Error(`${provider().title} не отдал ни одной бесплатной модели.`);
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Один запрос. При 429/5xx/пустом ответе перебирает бесплатные модели. */
export async function chat({ messages, models, maxTokens = 3000, temperature = 0.7, timeoutMs = 240000 }) {
  const clean = models.filter((m) => !LEAKY.test(m));
  const pool = clean.length ? clean : [...models];
  let lastError = null;

  for (let attempt = 0; attempt < pool.length * 2; attempt++) {
    const model = pool[attempt % pool.length];
    await assertFreeModel(model);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${provider().base}/chat/completions`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          model,
          messages,
          max_tokens: maxTokens,
          temperature,
          reasoning: { exclude: true },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`${model}: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
        await sleep(1200 + attempt * 800);
        continue;
      }
      if (!res.ok) {
        throw new Error(`${model}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
      }

      const json = await res.json();
      const msg = json.choices?.[0]?.message || {};
      let text = msg.content || '';
      if (Array.isArray(text)) text = text.map((part) => part.text || '').join('');
      text = String(text).trim();
      if (!text) {
        lastError = new Error(`${model}: пустой ответ`);
        continue;
      }
      if (!/[а-яА-Я]/.test(text) || /^(let me|i need to|the user|okay,? i)/i.test(text)) {
        lastError = new Error(`${model}: монолог вместо результата`);
        continue;
      }
      return { text, model: json.model || model, usage: json.usage || null, provider: providerName() };
    } catch (err) {
      clearTimeout(timer);
      if (err.name === 'AbortError') {
        lastError = new Error(`${model}: таймаут ${Math.round(timeoutMs / 1000)} с`);
        continue;
      }
      throw err;
    }
  }
  throw lastError || new Error('Все бесплатные модели отказали.');
}

// Модели, которые держат весь ответ в reasoning и отдают пустой content.
const LEAKY = /flint|liquid\/lfm|reflection\/beam|stealth\/glyph/i;
