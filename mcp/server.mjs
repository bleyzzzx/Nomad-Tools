#!/usr/bin/env node
// Встроенный MCP-сервер toolkit: stdio, JSON-RPC 2.0, без внешних зависимостей.
// Даёт любому агенту (Claude Code, Codex, Gemini CLI, Cursor, OpenCode) доступ
// к модели мира проекта, скиллам, команде LLM-ролей и проверкам.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadWorld, mergeFacts, saveWorld, renderWorld } from '../tools/team/world.mjs';

const TOOLKIT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const VERSION = '1.0.0';

function projectRoot() {
  const explicit = process.env.GAME_ROOT || process.env.TOOLKIT_TARGET;
  if (explicit) return path.resolve(explicit);
  const parent = path.resolve(TOOLKIT, '..');
  return fs.existsSync(path.join(parent, 'package.json')) ? parent : process.cwd();
}

function runNode(script, args, { timeoutMs = 300000, cwd = TOOLKIT } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, env: process.env });
    let out = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, out });
    });
  });
}

function frontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const meta = {};
  if (!m) return meta;
  for (const line of m[1].split(/\r?\n/)) {
    const mm = line.match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (mm) meta[mm[1]] = mm[2].trim();
  }
  return meta;
}

function listSkillFiles() {
  const dirs = [path.join(TOOLKIT, 'skills'), path.join(TOOLKIT, 'skills-extra')];
  const out = [];
  for (const dir of dirs) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = ent.isDirectory()
        ? path.join(dir, ent.name, 'SKILL.md')
        : ent.name.endsWith('.md')
          ? path.join(dir, ent.name)
          : null;
      if (!file || !fs.existsSync(file)) continue;
      const meta = frontmatter(fs.readFileSync(file, 'utf8'));
      out.push({ id: meta.name || path.basename(file, '.md'), description: meta.description || '', dir: path.relative(TOOLKIT, dir) });
    }
  }
  return out;
}

const TOOLS = [
  {
    name: 'project_facts',
    description: 'Показать накопленные факты о проекте (модель мира команды). Можно фильтровать по теме.',
    inputSchema: { type: 'object', properties: { topic: { type: 'string', description: 'Подстрока темы' } } },
  },
  {
    name: 'project_fact_add',
    description: 'Запомнить факт о проекте (тема | факт); повторная тема обновляет факт, тот же факт растёт в счётчике.',
    inputSchema: {
      type: 'object',
      properties: { topic: { type: 'string' }, fact: { type: 'string' } },
      required: ['topic', 'fact'],
    },
  },
  {
    name: 'skills_list',
    description: 'Список скиллов toolkit с описаниями.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'check_models',
    description: 'Проверить GLB-модели игры (меши, треугольники, габариты).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'self_test',
    description: 'Проверить целостность toolkit (файлы, скиллы, three, world, CLI).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'team_run',
    description: 'Запустить команду LLM-ролей (аналитик → дизайнер → техлид → ревьюер); модели — по политике MODEL_POLICY (по умолчанию бесплатные); отчёты пишутся в team/reports.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Что улучшить в проекте' },
        roles: { type: 'string', description: 'Через запятую: analyst,designer,lead,reviewer' },
      },
      required: ['task'],
    },
  },
];

async function callTool(name, args = {}) {
  const root = projectRoot();
  if (name === 'project_facts') {
    const world = loadWorld(root);
    const topic = String(args.topic || '').toLowerCase();
    const facts = topic ? world.facts.filter((f) => f.topic.toLowerCase().includes(topic)) : world.facts;
    const text = facts.length ? renderWorld({ facts }) : 'Фактов пока нет.';
    return text;
  }
  if (name === 'project_fact_add') {
    const world = loadWorld(root);
    const res = mergeFacts(world, [{ topic: args.topic, fact: args.fact }], { source: 'mcp' });
    await saveWorld(root, world);
    return `Сохранено (${res.added} новых, ${res.updated} обновлено, ${res.repeated} повторов). Всего фактов: ${world.facts.length}.`;
  }
  if (name === 'skills_list') {
    return listSkillFiles().map((s) => `${s.id} — ${s.description || '(без описания)'}`).join('\n');
  }
  if (name === 'check_models') {
    const r = await runNode(path.join(TOOLKIT, 'tools/checks/check-models.mjs'), [], { timeoutMs: 120000 });
    return r.out.trim().slice(-8000) || `(пусто, код ${r.code})`;
  }
  if (name === 'self_test') {
    const r = await runNode(path.join(TOOLKIT, 'tools/checks/self-test.mjs'), [], { timeoutMs: 120000 });
    return r.out.trim().slice(-8000) || `(пусто, код ${r.code})`;
  }
  if (name === 'team_run') {
    const argv = [path.join(TOOLKIT, 'run.mjs'), 'team', '--game', root, String(args.task || '')];
    if (args.roles) argv.push('--roles', String(args.roles));
    const r = await runNode(process.execPath, argv, { timeoutMs: 600000 });
    return r.out.trim().slice(-8000) || `(пусто, код ${r.code})`;
  }
  throw new Error(`Неизвестный инструмент: ${name}`);
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handle(msg) {
  if (msg.id === undefined) return undefined;
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
  try {
    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: msg.params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'toolkit', version: VERSION },
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call': {
        const text = await callTool(msg.params?.name, msg.params?.arguments || {});
        return reply({ content: [{ type: 'text', text: String(text) }] });
      }
      case 'resources/list':
        return reply({ resources: [] });
      case 'prompts/list':
        return reply({ prompts: [] });
      default:
        return fail(-32601, `Метод не найден: ${msg.method}`);
    }
  } catch (err) {
    return fail(-32000, err.message || String(err));
  }
}

let buf = '';
let inflight = 0;
let stdinEnded = false;
const maybeExit = () => {
  if (stdinEnded && inflight === 0 && buf.trim() === '') process.exit(0);
};
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    inflight++;
    handle(msg)
      .then((res) => {
        if (res) send(res);
      })
      .finally(() => {
        inflight--;
        maybeExit();
      });
  }
});
process.stdin.on('end', () => {
  stdinEnded = true;
  maybeExit();
});
