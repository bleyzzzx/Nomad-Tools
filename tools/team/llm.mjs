// Единый клиент для шлюзов: Kilo Code (по умолчанию), OpenRouter и своих OpenAI-совместимых
// провайдеров из providers.json. Политика моделей настраивается (MODEL_POLICY):
//   free-only  — по умолчанию; проходят только бесплатные модели;
//   allow-list — разрешены только модели из MODEL_ALLOW_LIST;
//   allow-paid — разрешены все модели каталога (оплата по ключу шлюза — на владельце).
// Вне зависимости от политики модели сверяются с живым каталогом шлюза.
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

const POLICIES = ['free-only', 'allow-list', 'allow-paid'];

export function modelPolicy() {
  const raw = (process.env.MODEL_POLICY || 'free-only').toLowerCase().trim();
  if (!POLICIES.includes(raw)) {
    throw new Error(`Неизвестная политика моделей: ${raw}. Доступны: ${POLICIES.join(', ')} (переменная MODEL_POLICY).`);
  }
  return raw;
}

export function modelAllowList() {
  return (process.env.MODEL_ALLOW_LIST || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Проверка модели по текущей политике:
 *   free-only  — только бесплатные модели шлюза (по умолчанию);
 *   allow-list — только модели из MODEL_ALLOW_LIST (через запятую, '*' — все);
 *   allow-paid — любая модель каталога шлюза.
 */
export async function checkModelAllowed(model) {
  const p = provider();
  const policy = modelPolicy();
  const found = (await catalog()).find((m) => m.id === model);
  if (!found) return { ok: false, reason: `Модель «${model}» не найдена в каталоге ${p.title}.` };
  if (policy === 'allow-paid') return { ok: true, model };
  if (policy === 'allow-list') {
    const allow = modelAllowList();
    if (!allow.length) return { ok: false, reason: 'Политика allow-list включена, но MODEL_ALLOW_LIST пуст.' };
    return allow.includes(model) || allow.includes('*')
      ? { ok: true, model }
      : { ok: false, reason: `«${model}» не входит в MODEL_ALLOW_LIST (${allow.join(', ')}).` };
  }
  if (!p.isFree(found)) {
    return {
      ok: false,
      reason: `«${model}» платная в ${p.title}, а действует политика free-only. Разрешить: MODEL_POLICY=allow-paid или MODEL_POLICY=allow-list + MODEL_ALLOW_LIST=${model}`,
    };
  }
  return { ok: true, model };
}

export async function assertModelAllowed(model) {
  const res = await checkModelAllowed(model);
  if (!res.ok) throw new Error(res.reason);
  return model;
}

/** Старое имя, оставлено для совместимости. */
export async function assertFreeModel(model) {
  return assertModelAllowed(model);
}

export async function pickModels(count = 3, requested = []) {
  const policy = modelPolicy();
  const allowed = new Set(
    policy === 'free-only'
      ? await freeModelIds()
      : policy === 'allow-list'
        ? (modelAllowList().includes('*') ? (await catalog()).map((m) => m.id) : modelAllowList())
        : (await catalog()).map((m) => m.id)
  );
  const out = [];
  for (const m of requested) {
    if (!allowed.has(m)) {
      throw new Error(
        `«${m}» недоступна при политике ${policy} на ${provider().title}. ` +
          `Доступно: ${[...allowed].slice(0, 12).join(', ')}${allowed.size > 12 ? ' …' : ''}`
      );
    }
    if (!out.includes(m)) out.push(m);
  }
  const preferred = provider().preferred.filter((m) => allowed.has(m));
  for (const m of preferred) {
    if (out.length >= count) break;
    if (!out.includes(m)) out.push(m);
  }
  for (const m of allowed) {
    if (out.length >= count) break;
    if (!out.includes(m)) out.push(m);
  }
  if (!out.length) {
    throw new Error(
      policy === 'free-only'
        ? `${provider().title} не отдал ни одной бесплатной модели.`
        : `При политике ${policy} пуст список доступных моделей на ${provider().title}.`
    );
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Один запрос. При 429/5xx/пустом ответе перебирает бесплатные модели. */
import {promptSize} from './budget.mjs';
export async function chat({ messages, models, failures, budget, role="chat", profiles, record, rounds=2, maxTokens = 3000, temperature = 0.7, timeoutMs = 240000 }) {
  const clean = models.filter((m) => !LEAKY.test(m));
  const pool = clean.length ? clean : [...models];
  let lastError = null;

  for (let attempt = 0; attempt < pool.length * rounds; attempt++) {
    const model = pool[attempt % pool.length];
    if(failures && failures.get(model)>=2) continue;
    await assertModelAllowed(model);
    const controller = new AbortController();
    let success=false, usage, status='error';
    const profile=profiles?.get(model);
    if(profile?.remaining===0 || profile?.cooldown>Date.now() ||
       (profile?.context && promptSize(messages)+maxTokens>profile.context)) continue;
    const ticket=budget?.reserve(messages,maxTokens,model,role);
    if(profile?.remaining>0) profile.remaining--;
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    try {
      const res = await fetch(`${provider().base}/chat/completions`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          model,
          messages,
          max_tokens: ticket?.output ?? maxTokens,
          temperature,
          reasoning: { exclude: true },
        }),
        signal: controller.signal,
      });
      status='HTTP '+res.status;
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`${model}: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
        if(res.status===429 && profile) {
          profile.cooldown=Date.now()+60000;

        } else if(attempt+1<pool.length*rounds) await sleep(1200 + attempt * 800);
        continue;
      }
      if (!res.ok) {
        throw new Error(`${model}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
      }

      const json = await res.json();
      usage=json.usage;
      status='invalid answer';
      const msg = json.choices?.[0]?.message || {};
      let text = msg.content || '';
      if (Array.isArray(text)) text = text.map((part) => part.text || '').join('');
      text = String(text).trim();
      if (!text) {
        lastError = new Error(`${model}: пустой ответ`);
        continue;
      }
      if (/^(let me|i need to|i should|i will|i'll|the user|okay,? i|ok,? let|first,? i|we need to|thinking process|hmm,)/i.test(text)) {
        lastError = new Error(`${model}: монолог вместо результата`);
        continue;
      }
      success=true;
      return { text, model: json.model || model, usage: json.usage || null, provider: providerName() };
    } catch (err) {
      clearTimeout(timer);
      if (err.name === 'AbortError') {
        status='timeout';
        lastError = new Error(`${model}: таймаут ${Math.round(timeoutMs / 1000)} с`);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      ticket?.finish(success?'ok':status,usage);
      record?.(model,success,status);
      if(failures && !success) failures.set(model,(failures.get(model)||0)+1);
    }
  }
  throw lastError || new Error('Все бесплатные модели отказали.');
}

// Модели, которые держат весь ответ в reasoning и отдают пустой content.
const LEAKY = /flint|liquid\/lfm|reflection\/beam|stealth\/glyph/i;
