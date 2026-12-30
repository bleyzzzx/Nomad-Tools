// Сбор контекста проекта для команды: дерево файлов + исходники в бюджете символов.
// Файлы с секретами в контекст не попадают, а секретные значения в коде заменяются заглушкой.
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLKIT_DIR = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.tmp',
  '.mlai',
  'team',
  'skills',
  'coverage',
  '.agents',
  '.claude',
  '.codex',
  '.gemini',
  '.cursor',
  '.opencode',
  '.vscode',
]);
// Собственные файлы тулкита, когда его корень совпадает с корнем проекта.
const TOOLKIT_TOP = new Set([
  'skills',
  'skills-extra',
  'catalog',
  'examples',
  'mcp',
  'tools',
  'asset-sources',
  '.github',
  'run.mjs',
  'KEY-TEMPLATES.md',
  'providers.example.json',
  'skills.lock.json',
]);
const INCLUDE_EXT = new Set(['.js', '.mjs', '.html', '.css', '.json', '.glsl', '.md']);

function samePath(a, b) {
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

function isToolkitDir(dir) {
  if (samePath(dir, TOOLKIT_DIR)) return true;
  try {
    const pkg = JSON.parse(fsSync.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return pkg?.name === 'nomad-tools';
  } catch {
    return false;
  }
}

const SECRET_NAME = /(^|[._-])(secret|secrets|credential|credentials|token|tokens|password|passwd|apikey|api[-_]?key|service[-_]?account|private[-_]?key|id_rsa|id_ed25519|keystore)([._-]|$)/i;
const SECRET_EXT = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.crt']);

export function isSecretFile(rel) {
  const base = path.posix.basename(String(rel).replace(/\\/g, '/'));
  if (/^\.env(\.|$)/i.test(base)) return true;
  if (SECRET_EXT.has(path.posix.extname(base).toLowerCase())) return true;
  return SECRET_NAME.test(base);
}

const FIVE = '-'.repeat(5);
const PEM_BLOCK = new RegExp(`${FIVE}BEGIN [A-Z ]*PRIVATE KEY${FIVE}[\\s\\S]*?${FIVE}END [A-Z ]*PRIVATE KEY${FIVE}`, 'g');
const SECRET_PATTERNS = [
  [PEM_BLOCK, '[СКРЫТО: приватный ключ]'],
  [/\b(?:sk-[A-Za-z0-9_-]{20,}|sk-or-v1-[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16})\b/g, '[СКРЫТО]'],
  // Имена в любом регистре: API_KEY, apiKey, client_secret, password, token, privateKey и т. п.
  [
    /(\b[A-Za-z0-9_$]*(?:api[_-]?key|apikey|secret|token|password|passwd|pwd|credential|private[_-]?key)[A-Za-z0-9_$]*\b['"]?\s*[:=]\s*)(['"`])([^'"`\r\n]{8,})\2/gi,
    '$1$2[СКРЫТО]$2',
  ],
];
const QUOTED_LITERAL = /(['"`])([^'"`\r\n]{32,512})\1/g;
// Шаблонные строки в бэктиках, в том числе многострочные; обычный код с ${} и пробелами не трогаем.
const TEMPLATE_LITERAL = /`([^`]{32,4096})`/g;

function shannonEntropy(value) {
  const counts = new Map();
  for (const ch of value) counts.set(ch, (counts.get(ch) || 0) + 1);
  let entropy = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function looksLikeRandomSecret(value) {
  if (/\s/.test(value) || value.includes('://')) return false;
  if (!/^[A-Za-z0-9+/=_.-]+$/.test(value)) return false;
  if (/^[.\w-]+(\/[.\w-]+)+$/.test(value)) return false;
  const letters = (value.match(/[A-Za-z]/g) || []).length;
  const digits = (value.match(/[0-9]/g) || []).length;
  if (!letters || digits < 2) return false;
  if (new Set(value).size < 8) return false;
  // snake_case/kebab-case из нескольких слов — идентификатор, а не токен.
  const words = value.split(/[_.\-/]+/).filter((s) => /^[A-Za-z]{2,}$/.test(s));
  if (words.length >= 2 && words.join('').length >= letters * 0.7) return false;
  // CamelCase из нескольких слов — тоже идентификатор.
  const camel = value.split(/[_.\-/0-9]+|(?=[A-Z])/).filter((s) => /^[A-Za-z]{3,}$/.test(s));
  if (camel.length >= 2 && camel.join('').length >= letters * 0.7) return false;
  // Случайный токен плотнее по алфавиту, чем словесная строка с цифрами.
  if (shannonEntropy(value) < 3.5) return false;
  return true;
}

export function redactSecrets(text) {
  let out = String(text);
  let hits = 0;
  for (const [re, rep] of SECRET_PATTERNS) {
    out = out.replace(re, (...args) => {
      hits++;
      return rep.replace(/\$(\d)/g, (_, n) => args[Number(n)] ?? '');
    });
  }
  out = out.replace(QUOTED_LITERAL, (match, quote, value) => {
    if (!looksLikeRandomSecret(value)) return match;
    hits++;
    return `${quote}[СКРЫТО]${quote}`;
  });
  out = out.replace(TEMPLATE_LITERAL, (match, raw) => {
    if (raw.includes('${')) return match;
    const value = raw.trim();
    if (!looksLikeRandomSecret(value)) return match;
    hits++;
    return '`[СКРЫТО]`';
  });
  return { text: out, hits };
}

async function walk(dir, root, out, skipped, depth = 0) {
  if (depth > 5) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const atToolkitRoot = samePath(root, TOOLKIT_DIR);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (atToolkitRoot && depth === 0 && TOOLKIT_TOP.has(entry.name)) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (isToolkitDir(full)) continue;
      await walk(full, root, out, skipped, depth + 1);
    } else if (entry.isFile()) {
      if (isSecretFile(rel)) {
        skipped.push(rel);
        continue;
      }
      if (entry.name.endsWith('.glb') || entry.name.endsWith('.png') || entry.name.endsWith('.lock')) {
        out.push({ rel, binary: true, size: (await fs.stat(full)).size });
        continue;
      }
      out.push({ rel, binary: false, size: (await fs.stat(full)).size });
    }
  }
}

export async function collectTree(root) {
  const out = [];
  const skipped = [];
  await walk(root, root, out, skipped);
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  skipped.sort();
  return { tree: out, skippedSecrets: skipped };
}

const STACK_LABEL = {
  three: 'Three.js',
  web: 'веб (JS/TS)',
  phaser: 'Phaser',
  pixi: 'PixiJS',
  godot: 'Godot',
  unity: 'Unity',
  generic: 'не определён — смотри код',
};

export async function detectProfile(root, tree) {
  let pkg = {};
  try {
    pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  } catch {
    // нет package.json — профиль по файлам
  }
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const files = tree.map((f) => f.rel);
  const has = (re) => files.some((f) => re.test(f));
  let stack = 'generic';
  if (has(/(^|\/)project\.godot$/)) stack = 'godot';
  else if (has(/(^|\/)ProjectSettings\/ProjectVersion\.txt$/) || has(/(^|\/)Assets\/.*\.cs$/)) stack = 'unity';
  else if (deps.phaser) stack = 'phaser';
  else if (deps['pixi.js'] || deps.pixi) stack = 'pixi';
  else if (deps.three) stack = 'three';
  else if (has(/^src\/.*\.(js|jsx|ts|tsx|mjs)$/)) stack = 'web';
  const hay = `${pkg.name || ''} ${pkg.description || ''} ${(pkg.keywords || []).join(' ')}`;
  let genre = null;
  if (/\b(fps|first[- ]person|shooter|doom|boomer)\b|шутер/i.test(hay)) genre = 'fps';
  else if (/roguelike|roguelite|рогалик/i.test(hay)) genre = 'roguelike';
  return {
    name: pkg.name || path.basename(root),
    description: String(pkg.description || '').slice(0, 300),
    stack,
    genre,
    scripts: Object.keys(pkg.scripts || {}),
    deps: Object.keys(deps).slice(0, 30),
  };
}

export function renderProfile(profile) {
  const lines = [
    `Проект: ${profile.name}${profile.description ? ` — ${profile.description}` : ''}`,
    `Стек: ${STACK_LABEL[profile.stack] || profile.stack}`,
    profile.genre && `Жанр: ${profile.genre === 'fps' ? 'шутер от первого лица' : 'рогалик'}`,
    profile.scripts.length && `npm-скрипты: ${profile.scripts.join(', ')}`,
  ].filter(Boolean);
  return lines.join('\n');
}

function importance(rel) {
  if (rel === 'index.html') return 0;
  if (rel === 'package.json') return 1;
  if (/^src\/main\.js$/.test(rel)) return 2;
  if (/^src\/core\//.test(rel)) return 3;
  if (/^src\/entities\//.test(rel)) return 4;
  if (/^src\/world\//.test(rel)) return 5;
  if (/^src\/effects\//.test(rel)) return 6;
  if (/^src\/ui\//.test(rel)) return 7;
  if (/^src\//.test(rel)) return 8;
  if (/^tools\//.test(rel)) return 9;
  return 10;
}

import { searchFiles, selectChunks } from './search.mjs';
import { keywords, score } from './routing.mjs';
export async function buildContext(root, { maxTotal = 120000, maxFile = 24000, task = "", only = [], vectors, cache=false } = {}) {
  if(!Number.isSafeInteger(maxTotal)||maxTotal<1) throw Error('Invalid --budget');
  const { tree, skippedSecrets } = await collectTree(root);
  const profile = await detectProfile(root, tree);
  const lines = [];
  let total = 0;

  const terms=keywords(task);
  const treeText = tree
    .map((f) => (f.binary ? `${f.rel} (${Math.round(f.size / 1024)} КБ)` : f.rel))
    .join('\n');
  lines.push((`## Дерево проекта\n${treeText}`).slice(0,Math.floor(maxTotal/5)));
  total=lines[0].length;

  const candidates = tree
    .filter((f) => !f.binary && INCLUDE_EXT.has(path.extname(f.rel)))
    .filter((f) => !/^(tools\/team|tools\/checks)\//.test(f.rel))
    .filter((f) => (only.length ? only.some((p) => f.rel.startsWith(p)) : true))
    .sort((a, b) => score(b.rel,terms)-score(a.rel,terms) || importance(a.rel) - importance(b.rel) || a.rel.localeCompare(b.rel));

  const files = [];
  const {ranked,stats}=await searchFiles(root,candidates,terms,task,redactSecrets,{vectors,cache});
  const redacted=stats.redacted;
  for (const file of ranked) {
    const budget = Math.min(maxFile, maxTotal - total - file.rel.length - 24);
    if (budget < 400) break;
    const limit=Math.min(budget,terms.length?8000:maxFile);
    const clipped=terms.length ? selectChunks(file.chunks,limit,terms)
      : file.chunks.map(c=>c.text).join('\n').slice(0,limit);
    const block = `## Файл: ${file.rel}\n\`\`\`\n${clipped}\n\`\`\``;
    files.push(file.rel);
    lines.push(block);
    total += block.length+2;
  }

  return { search:stats, text: lines.join('\n\n'), files, chars: total, profile, profileText: renderProfile(profile), skippedSecrets, redacted };
}
