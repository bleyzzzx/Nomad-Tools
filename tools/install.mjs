#!/usr/bin/env node
// Установщик toolkit: разворачивает скиллы, MCP-сервер и блок AGENTS.md в проект,
// чтобы после установки всё работало в Claude Code, Codex, Gemini CLI, Cursor, OpenCode и любом агенте.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLKIT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const MCP_SERVER = path.join(TOOLKIT, 'mcp', 'server.mjs');
const VERSION = '1.0.0';

const HELP = `node run.mjs install — установить toolkit в проект одной командой

  node run.mjs install                       в текущий проект (папка игры), все агенты, офлайн
  node run.mjs install -t <папка>            в указанную папку проекта
  node run.mjs install --agents claude,codex только выбранным агентам
  node run.mjs install --external            дополнительно подтянуть внешние паки скиллов (нужна сеть)
  node run.mjs install --force               перезаписать скиллы, даже если они уже есть
  node run.mjs install --dry-run             показать план без записи

Что ставится в проект (относительно его корня):
  .agents/skills/ .claude/skills/ .codex/skills/ .gemini/skills/ .cursor/skills/ .opencode/skills/
  .mcp.json .cursor/mcp.json .gemini/settings.json .codex/config.toml opencode.json .agents/mcp.json .vscode/mcp.json
  блок «toolkit» в AGENTS.md
Агенты: all, agents, claude, codex, gemini, cursor, opencode, vscode`;

function parseArgs(argv) {
  const opts = { target: null, agents: 'all', external: false, force: false, dryRun: false, quiet: false, postinstall: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '-t' || a === '--target') opts.target = argv[++i];
    else if (a === '--agents' || a === '-a') opts.agents = String(argv[++i] || 'all');
    else if (a === '--external') opts.external = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--quiet' || a === '-q') opts.quiet = true;
    else if (a === '--postinstall') opts.postinstall = true;
  }
  return opts;
}

const AGENT_DIRS = {
  agents: '.agents/skills',
  claude: '.claude/skills',
  codex: '.codex/skills',
  gemini: '.gemini/skills',
  cursor: '.cursor/skills',
  opencode: '.opencode/skills',
};

function looksLikeProject(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return Boolean(pkg.name) && pkg.name !== 'nomad-tools';
  } catch {
    return false;
  }
}

function samePath(a, b) {
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

export function isInsideToolkit(dir) {
  const self = path.resolve(TOOLKIT);
  const abs = path.resolve(dir);
  const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const a = fold(abs);
  const s = fold(self);
  return a === s || a.startsWith(s + path.sep);
}

export function resolveTarget(explicit, { postinstall = false } = {}) {
  if (explicit) return path.resolve(explicit);
  if (process.env.TOOLKIT_TARGET) return path.resolve(process.env.TOOLKIT_TARGET);
  const cwd = path.resolve(process.cwd());
  // Как npm-зависимость: postinstall идёт с cwd = папка пакета, а проект-потребитель лежит в INIT_CWD.
  // Ставим только в реальный проект-потребитель (package.json с другим именем); иначе no-op,
  // в том числе при npm install в самом тулките (INIT_CWD = корень пакета nomad-tools).
  if (postinstall) {
    const init = process.env.INIT_CWD ? path.resolve(process.env.INIT_CWD) : null;
    if (!init || samePath(init, TOOLKIT) || !looksLikeProject(init)) return null;
    return init;
  }
  const parent = path.resolve(TOOLKIT, '..');
  if (!isInsideToolkit(cwd) && looksLikeProject(cwd)) return cwd;
  if (looksLikeProject(parent)) return parent;
  return null;
}

function selectedAgents(arg) {
  if (!arg || arg === 'all') return ['agents', 'claude', 'codex', 'gemini', 'cursor', 'opencode', 'vscode'];
  const list = String(arg).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.includes('all')) return ['agents', 'claude', 'codex', 'gemini', 'cursor', 'opencode', 'vscode'];
  return [...new Set(list)].filter((a) => a === 'vscode' || AGENT_DIRS[a]);
}

// --- Скиллы: toolkit/skills/*.md и toolkit/skills-extra/<name>/ ---
function collectSkills() {
  const skills = [];
  const flat = path.join(TOOLKIT, 'skills');
  if (fs.existsSync(flat)) {
    for (const f of fs.readdirSync(flat).sort()) {
      if (!f.endsWith('.md')) continue;
      skills.push({ name: path.basename(f, '.md'), files: [{ from: path.join(flat, f), rel: 'SKILL.md' }] });
    }
  }
  const extra = path.join(TOOLKIT, 'skills-extra');
  if (fs.existsSync(extra)) {
    for (const ent of fs.readdirSync(extra, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!ent.isDirectory()) continue;
      const dir = path.join(extra, ent.name);
      const files = fs
        .readdirSync(dir)
        .filter((f) => !f.endsWith('.md') || path.basename(f).toUpperCase() !== 'ATTRIBUTION.MD')
        .map((f) => ({ from: path.join(dir, f), rel: f }));
      if (files.some((f) => f.rel === 'SKILL.md')) skills.push({ name: ent.name, files });
    }
  }
  return skills;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// JSONC (JSON с // и /* */ комментариями и висячими запятыми), как в .mcp.json / opencode.json / settings.json.
function stripJsonc(text) {
  const src = text.replace(/^\uFEFF/, '');
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i++;
      out += ' ';
      continue;
    }
    out += ch;
  }
  let clean = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    if (inString) {
      clean += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      clean += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      if (out[j] === '}' || out[j] === ']') continue;
    }
    clean += ch;
  }
  return clean;
}

export function parseJsonc(text, file = 'конфиг') {
  let data;
  try {
    data = JSON.parse(stripJsonc(text));
  } catch (err) {
    throw new Error(`не удалось разобрать JSON в ${file}: ${err.message}; файл не изменён`);
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`ожидался JSON-объект в ${file}; файл не изменён`);
  }
  return data;
}

async function readJsonc(file) {
  if (!fs.existsSync(file)) return {};
  const text = await fsp.readFile(file, 'utf8');
  if (!text.trim()) return {};
  return parseJsonc(text, file);
}

async function writeIfChanged(file, text, stats, { force = false } = {}) {
  const abs = path.resolve(file);
  const exists = fs.existsSync(abs);
  if (exists && !force && (await fsp.readFile(abs, 'utf8')) === text) return false;
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  await fsp.writeFile(abs, text, 'utf8');
  stats[exists ? 'updated' : 'created']++;
  return true;
}

const MCP_NAME = 'nomad-tools';

function isLegacyToolkitEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const parts = [
    ...(Array.isArray(entry.args) ? entry.args : []),
    ...(Array.isArray(entry.command) ? entry.command : typeof entry.command === 'string' ? [entry.command] : []),
  ].filter((s) => typeof s === 'string');
  return parts.some((s) => /(^|[\\/])mcp[\\/]server\.mjs$/i.test(s));
}

function dropLegacyToolkit(map, stats) {
  if (!map || typeof map !== 'object') return;
  if (!('toolkit' in map)) return;
  if (isLegacyToolkitEntry(map.toolkit)) delete map.toolkit;
  else {
    stats.kept = stats.kept || [];
    stats.kept.push('toolkit');
  }
}

async function mergeJsonMcp(file, shape, entry, stats, parsed) {
  const obj = parsed || (await readJsonc(file));
  const servers = shape === 'servers' ? (obj.servers = obj.servers || {}) : shape === 'opencode' ? (obj.mcp = obj.mcp || {}) : (obj.mcpServers = obj.mcpServers || {});
  dropLegacyToolkit(servers, stats);
  if (shape === 'servers') {
    servers[MCP_NAME] = { type: 'stdio', ...entry };
  } else if (shape === 'opencode') {
    obj.$schema = obj.$schema || 'https://opencode.ai/config.json';
    servers[MCP_NAME] = { type: 'local', command: ['node', MCP_SERVER], environment: entry.env, enabled: true };
  } else {
    servers[MCP_NAME] = entry;
  }
  await writeIfChanged(file, JSON.stringify(obj, null, 2) + '\n', stats);
}

async function upsertCodexToml(file, entry, stats) {
  const start = `# >>> ${MCP_NAME} mcp >>>`;
  const end = `# <<< ${MCP_NAME} mcp <<<`;
  const legacyStart = '# >>> toolkit mcp >>>';
  const legacyEnd = '# <<< toolkit mcp <<<';
  const q = (s) => JSON.stringify(String(s));
  const block = [
    start,
    `[mcp_servers."${MCP_NAME}"]`,
    'command = "node"',
    `args = [${q(MCP_SERVER)}]`,
    'startup_timeout_sec = 30',
    '',
    `[mcp_servers."${MCP_NAME}".env]`,
    `TOOLKIT_ROOT = ${q(entry.env.TOOLKIT_ROOT)}`,
    `GAME_ROOT = ${q(entry.env.GAME_ROOT)}`,
    end,
  ].join('\n');
  let text = '';
  if (fs.existsSync(file)) text = await fsp.readFile(file, 'utf8');
  if (text.includes(legacyStart) && text.includes(legacyEnd)) {
    const a = text.indexOf(legacyStart);
    const b = text.indexOf(legacyEnd) + legacyEnd.length;
    text = text.slice(0, a) + text.slice(b);
  }
  if (text.includes(start) && text.includes(end)) {
    const a = text.indexOf(start);
    const b = text.indexOf(end) + end.length;
    text = text.slice(0, a) + block + text.slice(b);
  } else {
    text = text.trim() ? text.replace(/\s*$/, '') + '\n\n' + block + '\n' : block + '\n';
  }
  await writeIfChanged(file, text, stats);
}

function agentsBlock(target) {
  const rel = (p) => path.relative(target, p).replace(/\\/g, '/');
  return `<!-- toolkit:start -->
## Toolkit: команда, скиллы, память проекта

Установлен переносимый набор инструментов (\`${rel(TOOLKIT)}/\`). Используй его вместо ручной работы:

- **Команда LLM-ролей** (модели по политике \`MODEL_POLICY\`, по умолчанию \`free-only\` — бесплатные; выборочно: \`keys policy allow-list --allow m1,m2\`; всё: \`keys policy allow-paid\`): \`node ${rel(TOOLKIT)}/run.mjs team "<задача>"\`. Отчёты — в \`team/reports/<дата>/\`.
- **Модель мира проекта**: факты о проекте копятся в \`team/world.json\`. Просмотр: \`node ${rel(TOOLKIT)}/run.mjs world\`, добавить: \`... world --add "тема | факт"\`.
- **Скиллы**: в \`.agents/skills/\` (и в папках твоего агента). Читай нужный \`SKILL.md\` перед работой по теме (game-feel, threejs-scene, fps-shooter, animate и др.). Обновить: \`node ${rel(TOOLKIT)}/run.mjs install\`.
- **MCP** уже прописан в конфигах агентов: сервер \`nomad-tools\` даёт инструменты \`project_facts\`, \`project_fact_add\`, \`skills_list\`, \`check_models\`, \`self_test\`, \`team_run\`.
- **Ключи из чата**: если человек прислал API-ключ, сохрани его командой \`node ${rel(TOOLKIT)}/run.mjs keys set <kilo|openrouter|свой> --stdin\` (ключ через stdin/heredoc), никогда не печатай и не коммить его. Если нужного шлюза нет — добавь свой адрес: \`node ${rel(TOOLKIT)}/run.mjs provider add <имя> --url <адрес> --free <модели> --key-stdin\`, затем \`keys use <имя>\`. Шаблоны сообщений — в \`${rel(TOOLKIT)}/KEY-TEMPLATES.md\`.
- **Проверки**: \`node ${rel(TOOLKIT)}/run.mjs self-test\`, \`check:models\`, \`smoke:enemies\`, \`smoke:weapons\`.

## Context budget

- Search with rg or grep first. Read only relevant lines (offset/limit).
- Never dump large files or logs. Filter output and cap it with head/tail.
- Reuse session findings. Recheck only changed or uncertain parts.
- For repeated failures, show only new errors and relevant lines.
<!-- toolkit:end -->`;
}

async function upsertAgentsMd(target, stats, dryRun) {
  const file = path.join(target, 'AGENTS.md');
  const block = agentsBlock(target);
  let text = fs.existsSync(file) ? await fsp.readFile(file, 'utf8') : '';
  const start = '<!-- toolkit:start -->';
  const end = '<!-- toolkit:end -->';
  if (text.includes(start) && text.includes(end)) {
    const a = text.indexOf(start);
    const b = text.indexOf(end) + end.length;
    text = text.slice(0, a) + block + text.slice(b);
  } else {
    text = text.trim() ? text.replace(/\s*$/, '') + '\n\n' + block + '\n' : block + '\n';
  }
  if (dryRun) return;
  await writeIfChanged(file, text, stats);
}

async function ensureEnvFile() {
  const env = path.join(TOOLKIT, '.env');
  const example = path.join(TOOLKIT, '.env.example');
  if (!fs.existsSync(env) && fs.existsSync(example)) {
    await fsp.copyFile(example, env);
    return true;
  }
  return false;
}

// --- Внешние паки скиллов (необязательно, нужна сеть) ---
function installExternal(log) {
  const catalogFile = path.join(TOOLKIT, 'catalog', 'external.json');
  if (!fs.existsSync(catalogFile)) return;
  let catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  } catch {
    return;
  }
  const env = {
    ...process.env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.sslBackend',
    GIT_CONFIG_VALUE_0: 'openssl',
  };
  for (const item of catalog.packs || []) {
    log(`Внешний пак: ${item.repo}${item.skill ? ` (${item.skill})` : ''}…`);
    const args = ['-y', 'skills', 'add', item.repo];
    if (item.skill) args.push('--skill', item.skill);
    args.push('-y');
    const res = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, {
      cwd: item.cwd === 'toolkit' ? TOOLKIT : process.cwd(),
      env,
      encoding: 'utf8',
      shell: process.platform === 'win32',
      timeout: 240000,
    });
    if (res.status === 0) log(`  ok: ${item.repo}`);
    else log(`  пропущен (${item.repo}): ${(res.stderr || res.stdout || res.error?.message || '').trim().split(/\r?\n/).pop() || 'нет сети'}`);
  }
}

export async function runInstall(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const log = opts.quiet ? () => {} : (m) => console.log(m);
  const target = resolveTarget(opts.target, { postinstall: opts.postinstall });
  if (!target) {
    if (opts.postinstall) {
      log('toolkit install: проект-потребитель не найден — пропущено (npm install в самом тулките).');
      return 0;
    }
    console.error('Не удалось определить папку проекта. Укажите её явно: node run.mjs install --target <папка>');
    return 1;
  }
  if (!fs.existsSync(target)) {
    console.error(`Папка проекта не найдена: ${target}`);
    return 1;
  }
  const agents = selectedAgents(opts.agents);
  const stats = { created: 0, updated: 0 };
  const mcpEntry = {
    command: 'node',
    args: [MCP_SERVER],
    env: { TOOLKIT_ROOT: TOOLKIT, GAME_ROOT: target },
  };

  log(`toolkit ${VERSION} → ${target}`);
  log(`Агенты: ${agents.join(', ')}`);

  const mcpFiles = [];
  if (agents.includes('claude')) mcpFiles.push(['.mcp.json', 'mcpServers']);
  if (agents.includes('cursor')) mcpFiles.push(['.cursor/mcp.json', 'mcpServers']);
  if (agents.includes('gemini')) mcpFiles.push(['.gemini/settings.json', 'mcpServers']);
  if (agents.includes('opencode')) mcpFiles.push(['opencode.json', 'opencode']);
  if (agents.includes('codex')) mcpFiles.push(['.codex/config.toml', 'toml']);
  if (agents.includes('vscode')) mcpFiles.push(['.vscode/mcp.json', 'servers']);
  if (agents.includes('agents') || agents.includes('claude') || agents.includes('codex')) mcpFiles.push(['.agents/mcp.json', 'mcpServers']);

  // Сначала читаем и проверяем все JSON-конфиги: битый файл не должен затираться и прерывать установку без записи.
  const parsedConfigs = new Map();
  try {
    for (const [rel, shape] of mcpFiles) {
      if (shape === 'toml') continue;
      const file = path.join(target, rel);
      parsedConfigs.set(file, await readJsonc(file));
    }
  } catch (err) {
    console.error(`Ошибка установки: ${err.message}`);
    return 1;
  }

  const skills = collectSkills();
  const skillDirs = agents.filter((a) => AGENT_DIRS[a]).map((a) => path.join(target, AGENT_DIRS[a]));
  const lock = { version: 2, source: 'nomad-tools', skills: {} };

  if (!opts.dryRun) {
    for (const dir of skillDirs) {
      for (const skill of skills) {
        for (const f of skill.files) {
          const dest = path.join(dir, skill.name, f.rel);
          await writeIfChanged(dest, await fsp.readFile(f.from, 'utf8'), stats, { force: opts.force && f.rel === 'SKILL.md' });
        }
      }
    }
    const lockFile = path.join(target, '.agents', 'skills-lock.json');
    const prevLock = await readJson(lockFile, { skills: {} });
    for (const skill of skills) lock.skills[skill.name] = { source: 'nomad-tools', path: `skills/${skill.name}`, version: VERSION };
    await writeIfChanged(lockFile, JSON.stringify({ ...prevLock, ...lock, skills: { ...(prevLock.skills || {}), ...lock.skills } }, null, 2) + '\n', stats);
  }
  log(`Скиллы: ${skills.length} → ${skillDirs.length} папок агентов`);

  if (!opts.dryRun) {
    for (const [rel, shape] of mcpFiles) {
      const file = path.join(target, rel);
      if (shape === 'toml') await upsertCodexToml(file, mcpEntry, stats);
      else await mergeJsonMcp(file, shape, mcpEntry, stats, parsedConfigs.get(file));
    }
    await upsertAgentsMd(target, stats, false);
    if (await ensureEnvFile()) stats.created++;
  } else {
    log('План: ' + mcpFiles.map(([rel]) => rel).join(', ') + ', AGENTS.md');
  }

  if (opts.external) {
    log('Внешние скиллы (нужна сеть):');
    installExternal(log);
  }

  if (stats.kept?.length && !opts.quiet) {
    log(`Сохранена чужая запись MCP "toolkit" (не от Nomad-Tools): ${stats.kept.length} шт.`);
  }
  if (!opts.dryRun && !opts.quiet) {
    log(`MCP-сервер: ${mcpFiles.length} конфигов (сервер ${MCP_NAME}: ${MCP_SERVER})`);
  }
  if (!opts.quiet) log(`Готово: создано ${stats.created}, обновлено ${stats.updated}. Дальше: node run.mjs team "задача"`);
  return 0;
}

const isMain = process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url));
if (isMain) {
  runInstall(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      if (process.argv.includes('--postinstall')) {
        console.error(`toolkit install: ${err.message}`);
        process.exitCode = 0;
      } else {
        console.error(`Ошибка установки: ${err.message}`);
        process.exitCode = 1;
      }
    });
}
