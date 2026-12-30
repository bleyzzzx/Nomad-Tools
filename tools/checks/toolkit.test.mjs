// Тесты toolkit: MCP-протокол, чат-клиент, ключи, установщик, фильтр секретов, переносимость ролей.
// Запуск: npm test (node --test tools/checks/toolkit.test.mjs). Сеть не требуется.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildContext, isSecretFile, redactSecrets } from '../team/context.mjs';
import { ROLES, roleById } from '../team/roles.mjs';
import { SKILLS, skillsForRole, syncSkills } from '../team/skills.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const NODE = process.execPath;
const RUN = path.join(ROOT, 'run.mjs');
const MCP = path.join(ROOT, 'mcp', 'server.mjs');
const TMP_BASE = path.join(ROOT, '.tmp');

async function tmp(name) {
  const dir = path.join(TMP_BASE, `test-${name}-${crypto.randomBytes(3).toString('hex')}`);
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

function runCli(args, { cwd = ROOT, env = {}, input } = {}) {
  const r = spawnSync(NODE, args, {
    cwd,
    env: { ...process.env, ...env },
    input,
    encoding: 'utf8',
    timeout: 60000,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}` };
}

function mcpSession(env) {
  const child = spawn(NODE, [MCP], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  let errBuf = '';
  let nextId = 1;
  const pending = new Map();
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    errBuf += chunk;
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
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
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        p(msg);
      }
    }
  });
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP timeout: ${method} (exit=${child.exitCode}, stderr=${errBuf.trim().slice(0, 500)})`));
      }, 30000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  const close = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      child.stdin.end();
    });
  return { request, notify, close, child };
}

test('MCP: протокол, скиллы с описаниями, факты и isError у team_run', async (t) => {
  const dir = await tmp('mcp');
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  await fsp.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'mcp-proj', dependencies: { three: '^0.160.0' } }));
  await fsp.writeFile(
    path.join(dir, 'providers.json'),
    JSON.stringify({
      providers: {
        deadend: { title: 'Dead End', base: 'http://127.0.0.1:9/v1', tokenEnv: [], staticModels: ['m1'] },
      },
    }),
  );
  const env = {
    GAME_ROOT: dir,
    TOOLKIT_ENV_FILE: path.join(dir, 'missing.env'),
    TOOLKIT_PROVIDERS_FILE: path.join(dir, 'providers.json'),
    TEAM_PROVIDER: 'deadend',
    MODEL_POLICY: 'free-only',
    KILO_API_KEY: '',
    JWT_TOKEN_2: '',
    OPENROUTER_API_KEY: '',
  };
  // Запросы уходят одним пакетом: stdio-клиенты вправе пайплайнить вызовы,
  // а сервер отвечает на всё, что успел прочитать до закрытия stdin.
  const sessions = [];
  const open = () => {
    const s = mcpSession(env);
    sessions.push(s);
    return s;
  };
  const initParams = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } };
  t.after(() => {
    for (const s of sessions) {
      try {
        s.child.kill();
      } catch {
        // уже завершён
      }
    }
  });

  const c1 = open();
  const [init, list, skills, unknown] = await Promise.all([
    c1.request('initialize', initParams),
    c1.request('tools/list', {}),
    c1.request('tools/call', { name: 'skills_list', arguments: {} }),
    c1.request('tools/call', { name: 'no_such_tool', arguments: {} }),
  ]);
  assert.equal(init.result.serverInfo.name, 'nomad-tools');
  const names = list.result.tools.map((x) => x.name);
  for (const n of ['project_facts', 'project_fact_add', 'skills_list', 'check_models', 'self_test', 'team_run']) {
    assert.ok(names.includes(n), `нет инструмента ${n}`);
  }
  const skillsText = skills.result.content[0].text;
  assert.ok(!/^[a-z0-9-]+ — >$/m.test(skillsText), 'description: > должен разворачиваться в текст');
  assert.match(skillsText, /^fps-shooter — Designs first-person shooter combat/im);
  assert.match(skillsText, /^router — \S.{40,}/m);
  assert.ok(unknown.error, 'неизвестный инструмент должен вернуть ошибку JSON-RPC');

  const c2 = open();
  const added = await c2.request('tools/call', { name: 'project_fact_add', arguments: { topic: 'stack', fact: 'Three.js + Vite' } });
  assert.equal(added.result.isError, undefined);
  assert.ok(fs.existsSync(path.join(dir, 'team', 'world.json')));

  const c3 = open();
  const facts = await c3.request('tools/call', { name: 'project_facts', arguments: {} });
  assert.match(facts.result.content[0].text, /Three\.js \+ Vite/);

  const c4 = open();
  const tr = await c4.request('tools/call', { name: 'team_run', arguments: { task: 'ping' } });
  assert.equal(tr.result?.isError, true, 'падение team_run должно быть isError: true');
  const trText = tr.result.content[0].text;
  assert.ok(!/SyntaxError|Invalid or unexpected token/.test(trText), `team_run запускает не тот файл: ${trText.slice(0, 300)}`);
  assert.match(trText, /роль|ответила|Шлюз|модел/i);
});

test('chat(): принимает ответ без кириллицы и отсекает монолог', async (t) => {
  const dir = await tmp('chat');
  const saved = {
    TOOLKIT_ENV_FILE: process.env.TOOLKIT_ENV_FILE,
    TOOLKIT_PROVIDERS_FILE: process.env.TOOLKIT_PROVIDERS_FILE,
    TEAM_PROVIDER: process.env.TEAM_PROVIDER,
    KILO_API_KEY: process.env.KILO_API_KEY,
    MODEL_POLICY: process.env.MODEL_POLICY,
    JWT_TOKEN_2: process.env.JWT_TOKEN_2,
  };
  process.env.TOOLKIT_ENV_FILE = path.join(dir, 'test.env');
  process.env.TOOLKIT_PROVIDERS_FILE = path.join(dir, 'providers.json');
  process.env.TEAM_PROVIDER = 'kilo';
  process.env.KILO_API_KEY = 'test-dummy-key';
  process.env.MODEL_POLICY = 'free-only';
  delete process.env.JWT_TOKEN_2;
  const realFetch = globalThis.fetch;
  const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } });
  const catalogRes = () => json({ data: [{ id: 'free-a:free', isFree: true }] });
  const chatRes = (content) => json({ model: 'free-a:free', choices: [{ message: { content } }] });
  t.after(async () => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await fsp.rm(dir, { recursive: true, force: true });
  });

  const llm = await import('../team/llm.mjs');
  const english = 'Recommendation: shorten the dash cooldown to 0.6 s.';
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/models')) return catalogRes();
    if (u.endsWith('/chat/completions')) return chatRes(english);
    throw new Error(`unexpected fetch ${u}`);
  };
  const ok = await llm.chat({ messages: [{ role: 'user', content: 'hi' }], models: ['free-a:free'] });
  assert.equal(ok.text, english, 'английский ответ не должен считаться монологом');

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/models')) return catalogRes();
    return chatRes('Let me think about the best option first.');
  };
  await assert.rejects(() => llm.chat({ messages: [{ role: 'user', content: 'hi' }], models: ['free-a:free'] }), /монолог/);

  let calls = 0;
  const real = 'Короткий ответ по делу.';
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/models')) return catalogRes();
    calls++;
    return chatRes(calls === 1 ? 'Let me think step by step.' : real);
  };
  const second = await llm.chat({ messages: [{ role: 'user', content: 'hi' }], models: ['free-a:free'] });
  assert.equal(second.text, real);
  assert.equal(calls, 2, 'после монолога должен быть повторный запрос');
});

test('keys: секрет не печатается, политика и провайдеры сохраняются', async (t) => {
  const dir = await tmp('keys');
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const envFile = path.join(dir, '.env');
  const provFile = path.join(dir, 'providers.json');
  const env = { TOOLKIT_ENV_FILE: envFile, TOOLKIT_PROVIDERS_FILE: provFile };
  const secret = 'sk-' + 'kilo-' + crypto.randomBytes(12).toString('hex');

  const set = runCli([RUN, 'keys', 'set', 'kilo', '--stdin'], { env, input: `${secret}\n` });
  assert.equal(set.status, 0, set.out);
  assert.ok(!set.out.includes(secret), 'ключ не должен попадать в вывод');
  assert.ok(fs.readFileSync(envFile, 'utf8').includes(secret), 'ключ должен сохраниться в .env');

  const status = runCli([RUN, 'keys'], { env });
  assert.equal(status.status, 0, status.out);
  assert.match(status.out, /KILO_API_KEY/);
  assert.ok(!status.out.includes(secret), 'статус не должен печатать значение ключа');

  const pol = runCli([RUN, 'keys', 'policy', 'allow-list', '--allow', 'free-a,free-b'], { env });
  assert.equal(pol.status, 0, pol.out);
  const envText = fs.readFileSync(envFile, 'utf8');
  assert.match(envText, /MODEL_POLICY=allow-list/);
  assert.match(envText, /MODEL_ALLOW_LIST=free-a,free-b/);

  const badPol = runCli([RUN, 'keys', 'policy', 'nonsense'], { env });
  assert.notEqual(badPol.status, 0, 'неизвестная политика должна отклоняться');

  const prov = runCli([RUN, 'provider', 'add', 'mygw', '--url', 'https://example.test/v1', '--free', 'm1', '--models', 'm1,m2'], { env });
  assert.equal(prov.status, 0, prov.out);
  const providers = JSON.parse(fs.readFileSync(provFile, 'utf8'));
  assert.equal(providers.providers.mygw.base, 'https://example.test/v1');
  const list = runCli([RUN, 'provider', 'list'], { env });
  assert.match(list.out, /mygw/);
});

test('install: раскладывает скиллы/MCP, идемпотентен, уважает dry-run и postinstall INIT_CWD', async (t) => {
  const proj = await tmp('install');
  const consumer = await tmp('postinstall');
  const dry = await tmp('dry');
  t.after(() => Promise.all([proj, consumer, dry].map((d) => fsp.rm(d, { recursive: true, force: true }))));
  await fsp.writeFile(path.join(proj, 'package.json'), JSON.stringify({ name: 'consumer-app' }));
  await fsp.writeFile(
    path.join(proj, '.mcp.json'),
    JSON.stringify({
      mcpServers: {
        toolkit: { command: 'node', args: ['/old/toolkit/mcp/server.mjs'] },
        other: { command: 'keep' },
      },
    }),
  );
  await fsp.writeFile(path.join(consumer, 'package.json'), JSON.stringify({ name: 'consumer-two' }));
  await fsp.writeFile(path.join(dry, 'package.json'), JSON.stringify({ name: 'dry-app' }));

  const first = runCli([RUN, 'install', '--target', proj, '--agents', 'all']);
  assert.equal(first.status, 0, first.out);
  assert.ok(fs.existsSync(path.join(proj, '.claude', 'skills', 'router', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(proj, '.claude', 'skills', 'animate', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(proj, '.agents', 'skills-lock.json')));
  assert.match(fs.readFileSync(path.join(proj, 'AGENTS.md'), 'utf8'), /<!-- toolkit:start -->/);

  const mcpJson = JSON.parse(fs.readFileSync(path.join(proj, '.mcp.json'), 'utf8'));
  assert.ok(mcpJson.mcpServers['nomad-tools'], 'MCP-сервер должен называться nomad-tools');
  assert.equal(mcpJson.mcpServers.toolkit, undefined, 'старая запись toolkit должна удаляться');
  assert.ok(mcpJson.mcpServers.other, 'чужие MCP-серверы должны сохраняться');
  assert.equal(mcpJson.mcpServers['nomad-tools'].env.GAME_ROOT, proj);
  assert.match(mcpJson.mcpServers['nomad-tools'].args[0], /mcp[\\/]server\.mjs$/);
  const toml = fs.readFileSync(path.join(proj, '.codex', 'config.toml'), 'utf8');
  assert.match(toml, /\[mcp_servers\."nomad-tools"\]/);
  assert.ok(!toml.includes('mcp_servers.toolkit'));
  const opencode = JSON.parse(fs.readFileSync(path.join(proj, 'opencode.json'), 'utf8'));
  assert.ok(opencode.mcp['nomad-tools']);
  const vscode = JSON.parse(fs.readFileSync(path.join(proj, '.vscode', 'mcp.json'), 'utf8'));
  assert.ok(vscode.servers['nomad-tools']);

  const second = runCli([RUN, 'install', '--target', proj, '--agents', 'all']);
  assert.equal(second.status, 0, second.out);
  assert.match(second.out, /создано 0, обновлено 0/);

  const dryRun = runCli([RUN, 'install', '--target', dry, '--agents', 'claude', '--dry-run']);
  assert.equal(dryRun.status, 0, dryRun.out);
  assert.ok(!fs.existsSync(path.join(dry, '.mcp.json')));
  assert.ok(!fs.existsSync(path.join(dry, '.claude')));
  assert.ok(!fs.existsSync(path.join(dry, 'AGENTS.md')));

  const post = runCli([path.join(ROOT, 'tools', 'install.mjs'), '--postinstall', '--quiet'], { cwd: ROOT, env: { INIT_CWD: consumer } });
  assert.equal(post.status, 0, post.out);
  assert.ok(fs.existsSync(path.join(consumer, '.mcp.json')), 'postinstall должен ставить в INIT_CWD, а не в демо-пример');
  assert.ok(fs.existsSync(path.join(consumer, '.claude', 'skills', 'router', 'SKILL.md')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'examples', 'hollow-choir', '.mcp.json')), 'демо-пример не должен трогаться');

  // postinstall из самого тулкита (npm install в корне) — no-op, демо-пример не трогаем.
  const selfInstall = runCli([path.join(ROOT, 'tools', 'install.mjs'), '--postinstall', '--quiet'], { cwd: ROOT, env: { INIT_CWD: ROOT } });
  assert.equal(selfInstall.status, 0, selfInstall.out);
  assert.ok(!fs.existsSync(path.join(ROOT, 'examples', 'hollow-choir', '.mcp.json')), 'npm install в тулките не должен ставить в демо-пример');

  if (process.platform === 'win32') {
    const { isInsideToolkit } = await import('../install.mjs');
    const demo = path.join(ROOT, 'examples', 'hollow-choir');
    assert.equal(isInsideToolkit(demo), true);
    assert.equal(isInsideToolkit(demo.toUpperCase()), true, 'путь внутри тулкита в другом регистре всё равно считается тулкитом');
    assert.equal(isInsideToolkit(path.resolve(ROOT, '..')), false);
  }
});

test('install: JSONC-комментарии и чужие записи сохраняются, битый конфиг не перезаписывается', async (t) => {
  const jsonc = await tmp('jsonc');
  const broken = await tmp('broken');
  const own = await tmp('own');
  t.after(() => Promise.all([jsonc, broken, own].map((d) => fsp.rm(d, { recursive: true, force: true }))));
  for (const d of [jsonc, broken, own]) await fsp.writeFile(path.join(d, 'package.json'), JSON.stringify({ name: 'cfg-app' }));

  const jsoncText = [
    '{',
    '  // мой комментарий',
    '  "mcpServers": {',
    '    "mine": { "command": "my-server" },',
    '  },',
    '}',
    '',
  ].join('\n');
  await fsp.writeFile(path.join(jsonc, '.mcp.json'), jsoncText);
  const r1 = runCli([RUN, 'install', '--target', jsonc, '--agents', 'claude']);
  assert.equal(r1.status, 0, r1.out);
  const parsed = JSON.parse(fs.readFileSync(path.join(jsonc, '.mcp.json'), 'utf8'));
  assert.deepEqual(parsed.mcpServers.mine, { command: 'my-server' }, 'чужой MCP-сервер должен сохраниться');
  assert.ok(parsed.mcpServers['nomad-tools'], 'nomad-tools должен добавиться');

  const brokenText = '{\n  "mcpServers": {\n    "mine": { "command": "my-server" }\n';
  await fsp.writeFile(path.join(broken, '.mcp.json'), brokenText);
  const r2 = runCli([RUN, 'install', '--target', broken, '--agents', 'claude']);
  assert.notEqual(r2.status, 0, 'битый конфиг должен приводить к ошибке');
  assert.match(r2.out, /не удалось разобрать JSON/i);
  assert.equal(fs.readFileSync(path.join(broken, '.mcp.json'), 'utf8'), brokenText, 'битый файл не должен перезаписываться');
  assert.ok(!fs.existsSync(path.join(broken, '.claude')), 'при ошибке ничего не ставится');

  await fsp.writeFile(
    path.join(own, '.mcp.json'),
    JSON.stringify({ mcpServers: { toolkit: { command: 'my-own-toolkit', args: ['serve'] } } }),
  );
  const r3 = runCli([RUN, 'install', '--target', own, '--agents', 'claude']);
  assert.equal(r3.status, 0, r3.out);
  const ownParsed = JSON.parse(fs.readFileSync(path.join(own, '.mcp.json'), 'utf8'));
  assert.deepEqual(ownParsed.mcpServers.toolkit, { command: 'my-own-toolkit', args: ['serve'] }, 'чужая запись toolkit не должна удаляться');
  assert.ok(ownParsed.mcpServers['nomad-tools']);
});

test('buildContext: пропускает файлы с секретами, скрывает значения и определяет стек/жанр', async (t) => {
  const dir = await tmp('context');
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const write = async (rel, content) => {
    const full = path.join(dir, rel);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, content);
  };
  const fakeSk = 'sk-' + 'or-v1-' + 'A1b2C3d4E5f6G7h8I9j0Klmn';
  const fakeAssign = 'API_' + 'KEY = "' + 'hidden' + 'value' + '12345"';
  await write('package.json', JSON.stringify({ name: 'twin-game', description: 'Top-down shooter', dependencies: { three: '^0.160.0' } }));
  await write('src/main.js', `const k = ${JSON.stringify(fakeSk)};\nconst cfg = ${fakeAssign};\nconsole.log('ok');\n`);
  await write('src/enemy.js', 'export const hp = 10;\n');
  await write(
    'src/settings.js',
    [
      'const apiKey = "hiddenvalueapi12";',
      'const password = "hiddenvaluepass12";',
      'const token = "hiddenvaluetok12";',
      'const cfg = {"client_secret":"hiddenvaluesec12"};',
      'const blob = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6";',
      'const multi = `',
      '  z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4',
      '`;',
      'const levelId = "level1_boss_walk_animation_clip_name";',
      'const camelId = "defaultEnemyHealthMultiplier2026";',
      'const keep = "This is a long ordinary sentence that should stay intact.";',
      '',
    ].join('\n'),
  );
  await write('credentials.json', JSON.stringify({ password: 'hiddenvalue12345' }));
  await write('config.token.json', JSON.stringify({ token: 'hiddenvalue12345' }));
  await write('certs/server.pem', 'not a real cert');
  await write('.env.local', 'SECRET=hiddenvalue12345');
  await write('service-account.json', '{}');

  assert.equal(isSecretFile('credentials.json'), true);
  assert.equal(isSecretFile('certs/server.pem'), true);
  assert.equal(isSecretFile('.env'), true);
  assert.equal(isSecretFile('src/token-store.js'), true);
  assert.equal(isSecretFile('src/main.js'), false);

  const ctx = await buildContext(dir);
  assert.deepEqual(ctx.files.sort(), ['package.json', 'src/enemy.js', 'src/main.js', 'src/settings.js']);
  for (const s of ['credentials.json', 'config.token.json', 'certs/server.pem', '.env.local', 'service-account.json']) {
    assert.ok(ctx.skippedSecrets.includes(s), `секрет не отмечен: ${s}`);
    assert.ok(!ctx.files.includes(s), `секрет попал в контекст: ${s}`);
  }
  assert.ok(!ctx.text.includes(fakeSk), 'ключ не должен быть в тексте контекста');
  assert.ok(!ctx.text.includes('hiddenvalue12345'), 'значение секрета не должно быть в тексте контекста');
  for (const v of [
    'hiddenvalueapi12',
    'hiddenvaluepass12',
    'hiddenvaluetok12',
    'hiddenvaluesec12',
    'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
    'z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4',
  ]) {
    assert.ok(!ctx.text.includes(v), `значение секрета не скрыто: ${v}`);
  }
  assert.ok(ctx.text.includes('This is a long ordinary sentence that should stay intact.'), 'обычный текст не должен скрываться');
  assert.ok(ctx.text.includes('level1_boss_walk_animation_clip_name'), 'snake_case-идентификатор не должен скрываться');
  assert.ok(ctx.text.includes('defaultEnemyHealthMultiplier2026'), 'CamelCase-идентификатор не должен скрываться');
  assert.equal(redactSecrets('const id = "level1_boss_walk_animation_clip_name";').hits, 0);
  const multi = redactSecrets('const key = `\n  z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4\n`;');
  assert.equal(multi.hits, 1, 'многострочная шаблонная строка со случайным токеном должна скрываться');
  assert.ok(!multi.text.includes('z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4'));
  assert.ok(ctx.redacted >= 7, `ожидалось >= 7 скрытых значений, получено ${ctx.redacted}`);
  const r = redactSecrets('const apiKey = "abcdefgh12345";\npassword: "abcdefgh12345";\n{"client_secret":"abcdefgh12345"}');
  assert.equal(r.hits, 3, 'имена секретов в camelCase/snake_case должны скрываться');
  assert.equal(ctx.profile.stack, 'three');
  assert.equal(ctx.profile.genre, 'fps');
  assert.match(ctx.profileText, /Three\.js/);
});

test('роли и скиллы переносимы: без привязки к демо-игре', () => {
  for (const role of ROLES) {
    const text = `${role.system}\n${role.build('задача', 'ctx', {}, 'Проект: my-app').toString()}`;
    assert.ok(!/hollow[- ]choir/i.test(text), `роль ${role.id} упоминает демо-игру`);
    assert.ok(!/выбор (дара|перка)/i.test(text), `роль ${role.id} зашита под механики демо`);
  }
  const designer = roleById('designer');
  assert.ok(!/DOOM|Ultrakill/i.test(designer.system), 'дизайнер не должен быть зашит под конкретный жанр');
  assert.match(designer.build('t', 'ctx', {}, 'Проект: my-app\nСтек: Godot'), /Проект: my-app/);

  const threeFps = skillsForRole('designer', { stack: 'three', genre: 'fps' });
  assert.ok(threeFps.includes('threejs-light'));
  assert.ok(threeFps.includes('fps-shooter'));
  assert.ok(threeFps.includes('game-feel'));
  const godotRogue = skillsForRole('designer', { stack: 'godot', genre: 'roguelike' });
  assert.ok(godotRogue.includes('roguelike'));
  assert.ok(!godotRogue.some((id) => id.startsWith('threejs-')), 'для Godot не нужны Three.js-скиллы');
  assert.ok(!skillsForRole('analyst', { stack: 'three', genre: 'fps' }).includes('fps-shooter'));
});

test('buildContext: не включает папку тулкита и служебные папки агентов, но берёт examples проекта', async (t) => {
  const dir = await tmp('context-toolkit');
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const write = async (rel, content) => {
    const full = path.join(dir, rel);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, content);
  };
  await write('package.json', JSON.stringify({ name: 'real-game', description: 'Top-down shooter', dependencies: { three: '^0.160.0' } }));
  await write('src/main.js', 'console.log("game");\n');
  await write('Nomad-Tools/package.json', JSON.stringify({ name: 'nomad-tools' }));
  await write('Nomad-Tools/catalog/external.json', '[]');
  await write('Nomad-Tools/src/leak.js', 'export const x = 1;\n');
  await write('Nomad-Tools/examples/hollow-choir/src/main.js', 'console.log("demo");\n');
  await write('vendor-tools/package.json', JSON.stringify({ name: 'nomad-tools' }));
  await write('vendor-tools/leak.json', '{}');
  await write('examples/demo/src/main.js', 'console.log("example");\n');
  await write('.claude/skills/router/SKILL.md', '# router\n');

  const ctx = await buildContext(dir);
  assert.deepEqual(ctx.files.sort(), ['examples/demo/src/main.js', 'package.json', 'src/main.js']);
  for (const bad of ['Nomad-Tools/', 'vendor-tools/', '.claude/']) {
    assert.ok(!ctx.text.includes(bad), `в контекст попал путь ${bad}`);
  }
  assert.equal(ctx.profile.stack, 'three');
});

test('syncSkills: пиннинг по lock, подмена sha, короткий sha, --latest, fail-closed и офлайн', async (t) => {
  const rootA = await tmp('skills-lock');
  const rootB = await tmp('skills-short');
  const rootC = await tmp('skills-latest');
  const rootD = await tmp('skills-offline');
  const rootE = await tmp('skills-pinned-offline');
  const rootF = await tmp('skills-latest-offline');
  t.after(() => Promise.all([rootA, rootB, rootC, rootD, rootE, rootF].map((d) => fsp.rm(d, { recursive: true, force: true }))));
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const commitA = 'a'.repeat(40);
  const commitB = 'b'.repeat(40);
  const bodyFor = (id) => `# ${id} skill\n`;
  const hashFor = (id) => crypto.createHash('sha256').update(bodyFor(id), 'utf8').digest('hex');
  const lockFor = (commit, files, updatedAt = '2000-01-01T00:00:00.000Z') => ({
    repo: 'gamedev-skills/awesome-gamedev-agent-skills',
    commit,
    updatedAt,
    files,
  });
  const allFiles = () => Object.fromEntries(SKILLS.map((s) => [s.id, { path: s.path, sha256: hashFor(s.id) }]));

  const calls = [];
  const mockFetch = ({ commits = {}, offline = false, apiDown = false } = {}) => async (url) => {
    const u = String(url);
    calls.push(u);
    if (offline) throw new Error('offline');
    const api = u.match(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+\/commits\/(.+)$/);
    if (api) {
      if (apiDown) return new Response('{"message":"rate limit"}', { status: 403 });
      const sha = commits[decodeURIComponent(api[1])];
      return sha ? new Response(JSON.stringify({ sha }), { status: 200 }) : new Response('{}', { status: 404 });
    }
    const prefix = 'https://raw.githubusercontent.com/gamedev-skills/awesome-gamedev-agent-skills/';
    if (u.startsWith(prefix)) {
      const rest = u.slice(prefix.length);
      for (const s of SKILLS) {
        if (rest.endsWith(`/${s.path}`) && (rest.startsWith(`${commitA}/`) || rest.startsWith(`${commitB}/`))) {
          return new Response(bodyFor(s.id), { status: 200 });
        }
        if (rest.endsWith(`/${s.path}`) && rest.startsWith('main/')) return new Response(bodyFor(s.id), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }
    throw new Error(`неожиданный запрос: ${u}`);
  };

  // Подмена sha и отсутствие записи в lock: файл не обновляется.
  const lockText = JSON.stringify(
    lockFor(commitA, {
      router: { path: 'router/SKILL.md', sha256: hashFor('router') },
      performance: { path: 'skills/disciplines/performance-optimization/SKILL.md', sha256: '0'.repeat(64) },
    }),
    null,
    2,
  );
  await fsp.writeFile(path.join(rootA, 'skills.lock.json'), lockText);
  globalThis.fetch = mockFetch();
  const resA = await syncSkills(rootA, { quiet: true });
  assert.deepEqual(resA.done, ['router'], 'при несовпадении sha и отсутствии записи в lock файлы не принимаются');
  assert.equal(resA.errors.length, SKILLS.length - 1, 'каждый пропущенный файл должен попасть в errors');
  assert.equal(resA.commit, commitA);
  assert.equal(resA.pinned, true);
  assert.ok(fs.existsSync(path.join(rootA, 'skills', 'router.md')));
  assert.ok(!fs.existsSync(path.join(rootA, 'skills', 'performance.md')));
  assert.ok(!fs.existsSync(path.join(rootA, 'skills', 'threejs-scene.md')));
  assert.equal(fs.readFileSync(path.join(rootA, 'skills.lock.json'), 'utf8'), lockText, 'lock не должен переписываться, если ничего не изменилось');

  // Все записи на месте и совпадают — повторный sync не трогает lock (updatedAt прежний).
  const lockText2 = JSON.stringify(lockFor(commitA, allFiles()), null, 2);
  await fsp.writeFile(path.join(rootA, 'skills.lock.json'), lockText2);
  const resA2 = await syncSkills(rootA, { quiet: true });
  assert.equal(resA2.done.length, SKILLS.length);
  assert.equal(resA2.errors.length, 0);
  assert.equal(fs.readFileSync(path.join(rootA, 'skills.lock.json'), 'utf8'), lockText2, 'lock не должен меняться без изменений');

  // Короткий sha резолвится через API, raw-запрос идёт по полному SHA.
  calls.length = 0;
  globalThis.fetch = mockFetch({ commits: { abc1234: commitB } });
  const resB = await syncSkills(rootB, { quiet: true, ref: 'abc1234' });
  assert.equal(resB.done.length, SKILLS.length);
  assert.equal(resB.pinned, true);
  assert.ok(calls.some((u) => u.endsWith('/commits/abc1234')), 'короткий sha должен резолвиться через API');
  assert.ok(calls.some((u) => u.includes(`/${commitB}/`)), 'скачивание должно идти по полному SHA');
  assert.ok(!calls.some((u) => u.includes('/abc1234/')), 'raw не должен использовать короткий sha');
  assert.equal(JSON.parse(fs.readFileSync(path.join(rootB, 'skills.lock.json'), 'utf8')).commit, commitB);

  // --latest: берёт свежий main через API и переписывает lock.
  await fsp.writeFile(path.join(rootC, 'skills.lock.json'), JSON.stringify(lockFor(commitA, allFiles()), null, 2));
  globalThis.fetch = mockFetch({ commits: { main: commitB } });
  const resC = await syncSkills(rootC, { quiet: true, latest: true });
  assert.equal(resC.done.length, SKILLS.length);
  assert.equal(resC.pinned, true);
  const lockC = JSON.parse(fs.readFileSync(path.join(rootC, 'skills.lock.json'), 'utf8'));
  assert.equal(lockC.commit, commitB);
  assert.notEqual(lockC.updatedAt, '2000-01-01T00:00:00.000Z');

  // Полный офлайн без lock: fail-closed — ошибка, подсказка про --latest, ничего не скачано.
  globalThis.fetch = mockFetch({ offline: true });
  await assert.rejects(() => syncSkills(rootD, { quiet: true }), /не удалось узнать коммит[\s\S]*--latest/i);
  assert.ok(!fs.existsSync(path.join(rootD, 'skills', 'router.md')));
  assert.ok(!fs.existsSync(path.join(rootD, 'skills.lock.json')));

  // API недоступен (например, rate limit): без lock тоже отказ; явный ref не резолвится — отказ.
  globalThis.fetch = mockFetch({ apiDown: true });
  await assert.rejects(() => syncSkills(rootD, { quiet: true }), /обновление отменено/i);
  await assert.rejects(() => syncSkills(rootD, { quiet: true, ref: 'abc1234' }), /не удалось разрешить коммит/i);

  // Офлайн с запиненным lock: файлы не трогаются, ошибки перечислены (CLI вернёт ненулевой код).
  const lockE = JSON.stringify(lockFor(commitA, allFiles()), null, 2);
  await fsp.writeFile(path.join(rootE, 'skills.lock.json'), lockE);
  globalThis.fetch = mockFetch({ offline: true });
  const resE = await syncSkills(rootE, { quiet: true });
  assert.deepEqual(resE.done, []);
  assert.equal(resE.errors.length, SKILLS.length);
  assert.equal(resE.pinned, true);
  assert.ok(!fs.existsSync(path.join(rootE, 'skills', 'router.md')));
  assert.equal(fs.readFileSync(path.join(rootE, 'skills.lock.json'), 'utf8'), lockE);

  // Явный --latest при недоступном API: единственный fail-open — качаем ветку без пиннинга, lock не переписываем.
  const lockF = JSON.stringify(lockFor(commitA, allFiles()), null, 2);
  await fsp.writeFile(path.join(rootF, 'skills.lock.json'), lockF);
  calls.length = 0;
  globalThis.fetch = mockFetch({ apiDown: true });
  const resF = await syncSkills(rootF, { quiet: true, latest: true });
  assert.equal(resF.done.length, SKILLS.length);
  assert.equal(resF.pinned, false);
  assert.equal(resF.commit, 'main');
  assert.equal(resF.errors.length, 0);
  assert.ok(calls.some((u) => u.includes('/main/')), '--latest без API должен качать ветку main');
  assert.equal(fs.readFileSync(path.join(rootF, 'skills.lock.json'), 'utf8'), lockF, 'lock при скачивании без пиннинга не переписывается');
});

import { route, excerpt, keywords } from '../team/routing.mjs';
test('router preserves approved pool, explicit order and failure penalties',()=>{
  const pool=['light-flash','large'];
  assert.deepEqual(route(pool,'lead','',new Map()),['large','light-flash']);
  assert.deepEqual(route(pool,'lead','',new Map(),true),pool);
  assert.deepEqual(route(pool,'analyst','',new Map([['light-flash',1]])),['large','light-flash']);
  assert.deepEqual(route([],'lead','',new Map()),[]);
});
test('excerpt keeps late matches, source lines and budget',()=>{
  const text='abc\n'.repeat(1000)+'Needle\nNeedle';
  const result=excerpt(text,keywords('needle'),16);
  assert.equal(result,'1001: Needle');
  assert.equal(excerpt(text,[],8),'abc\nabc\n');
  assert.ok(excerpt(text,['missing'],10).length<=10);
});

import {createBudget,promptSize} from '../team/budget.mjs';
import {modelState,handoff} from '../team/portable.mjs';
import {mergeFacts,renderWorld} from '../team/world.mjs';

test('shared reservations, retries, missing telemetry and settlement',()=>{
  const messages=[{role:'user',content:'Привет'}];
  const size=promptSize(messages);
  const {ledger,reserve}=createBudget(size+160);
  const a=reserve(messages,300,'a','one');
  assert.equal(a.output,160);
  assert.throws(()=>reserve(messages,200,'b','two'),/budget/);
  a.finish('ok',{total_tokens:25});
  a.finish('ok',{total_tokens:10});
  assert.equal(ledger.charged,25);
  reserve(messages,200,'b','two').finish('error');
  assert.equal(ledger.charged,ledger.limit);
  assert.throws(()=>createBudget(-1));
});

test('model profiles, limited quota, context and persistent cooldown',async t=>{
  const dir=await tmp('profiles');
  t.after(()=>fsp.rm(dir,{recursive:true,force:true}));
  await fsp.mkdir(path.join(dir,'team'));
  await fsp.writeFile(path.join(dir,'team','models.json'),JSON.stringify({tiny:{context:100},empty:{remaining:0}}));
  const ids=['tiny','empty','go/qwen4-max','go/deepseek-v4.1-flash#max'];
  const load=()=>modelState(dir,'go',ids.map(id=>({id})));
  const a=await load();
  const pick=p=>route(ids,'lead','',new Map(),false,p.profiles,101);
  assert.deepEqual(pick(a),[ids[3],ids[2]]);
  a.record(ids[3],false,'HTTP 429');
  await a.save();
  assert.deepEqual(pick(await load()),[ids[2]]);
});

test('Russian task ranks code content; vectors cache follows project and invalidates',async t=>{
  const root=await tmp('vectors');
  t.after(()=>fsp.rm(root,{recursive:true,force:true}));
  const dir=path.join(root,'demo');
  await fsp.mkdir(dir);
  const vectors=path.join(root,'words.json');
  await fsp.writeFile(vectors,JSON.stringify({dim:2,words:{заяц:[1,0],rabbit:[1,0],cube:[0,1]}}));
  await fsp.writeFile(path.join(dir,'a.js'),'cube');
  await fsp.writeFile(path.join(dir,'z.js'),'startLoginSession();\nrabbit');
  assert.equal((await buildContext(dir,{task:'почини вход'})).files[0],'z.js');
  const opts={task:'заяц',vectors,cache:true,maxTotal:500};
  const a=await buildContext(dir,opts);
  assert.equal(a.files[0],'z.js');
  assert.ok(a.text.length<=500);
  const dest=path.join(root,'moved');
  await fsp.rename(dir,dest);
  assert.equal((await buildContext(dest,opts)).search.hits,2);
  await fsp.writeFile(path.join(dest,'z.js'),'new');
  assert.equal((await buildContext(dest,opts)).search.hits,1);
});

test('manual decisions survive learning; stale facts filtered; handoff includes tail',()=>{
  const w={facts:[]};
  mergeFacts(w,[{topic:'db',fact:'SQLite'}]);
  mergeFacts(w,[{topic:'db',fact:'other'},{topic:'old',fact:'deprecated'}],{source:'team:test',now:'2020-01-01'});
  assert.match(renderWorld(w),/SQLite/);
  assert.doesNotMatch(renderWorld(w),/deprecated/);
  assert.match(handoff({reviewer:{text:'ok\n'.repeat(500)+'Risk: unfinished'}}),/unfinished/);
});

test('offline team flow includes retry, four roles, archivist and usage',async t=>{
  const dir=await tmp('offline');
  t.after(()=>fsp.rm(dir,{recursive:true,force:true}));
  const hook=path.join(dir,'mock.cjs');
  await fsp.writeFile(hook,`
let n=0;
global.fetch=async (url,opts)=>{
  if(url.endsWith('/models')) return Response.json({data:[{id:'local:free',isFree:true}]});
  const request=JSON.parse(opts.body);
  if(request.model!=='local:free') throw Error('unexpected model');
  return Response.json({model:request.model,choices:[{message:{content:++n===1?'':'Useful project response for testing with enough characters to trigger learning.'}}],usage:{total_tokens:50}});
};`);
  const out=path.join(dir,'team','test');
  const run=spawnSync(process.execPath,['--require',hook,'run.mjs','team','--game',dir,'--out',out,'--tokens','500000','demo'],{
    cwd:ROOT,encoding:'utf8',timeout:15000,env:{...process.env,TEAM_PROVIDER:'kilo',KILO_API_KEY:'test-dummy-key',MODEL_POLICY:'free-only',TOOLKIT_ENV_FILE:path.join(dir,'test.env'),TOOLKIT_PROVIDERS_FILE:path.join(dir,'providers.json')}});
  assert.equal(run.status,0,run.stderr.slice(-500));
  const meta=JSON.parse(await fsp.readFile(path.join(out,'meta.json'),'utf8'));
  assert.equal(meta.runs.length,4);
  assert.equal(meta.budget.attempts.length,6);
  assert.equal(meta.budget.reported,300);
  assert.equal(meta.budget.attempts.at(-1).role,'archivist');
});

import {grade,metrics,suiteId,standard} from '../team/metrics.mjs';

test('strict benchmark grading and isolation across providers, time and suites',()=>{
  assert.equal(grade('["1-10-2",2,"object","132",429]',standard.answers),5);
  assert.equal(grade('["1-10-2", 2, "object", "132", "429"]',standard.answers),4);
  assert.equal(grade('invalid',standard.answers),0);
  assert.equal(grade('[2,3]',[2]),0);
  assert.throws(()=>suiteId({prompt:'',answers:[]}));
  const a={model:'x',provider:'a',suite:suiteId(standard),at:Date.now(),passed:5,total:5,ms:1};
  const m=metrics([a,{...a,provider:'b'},{...a,at:0},{...a,suite:'test'}],'a');
  assert.equal(m.get('x').runs,1);
  assert.equal(m.get('x').bonus,1);
});

test('portable benchmark, router feedback, budget preflight and offline stats',async t=>{
  const dir=await tmp('bench');
  t.after(()=>fsp.rm(dir,{recursive:true,force:true}));
  const hook=path.join(dir,'mock.cjs');
  await fsp.writeFile(hook,`
global.fetch=async(url,opts)=>{
  if(url.endsWith('/models')) return Response.json({data:['a','b'].map(id=>({id,isFree:true}))});
  const m=JSON.parse(opts.body).model;
  return Response.json({model:m,choices:[{message:{content:m==='b'?'[2]':'[1]'}}],usage:{total_tokens:12}});
};`);
  const suite={prompt:'Private example, 1+1? Return JSON array',answers:[2]};
  const file=path.join(dir,'suite.json');
  await fsp.writeFile(file,JSON.stringify(suite));
  const run=(cmd,...args)=>spawnSync(process.execPath,['--require',hook,'run.mjs',cmd,'--game',dir,'--suite',file,...args],{
    cwd:ROOT,encoding:'utf8',timeout:6000,env:{...process.env,TEAM_PROVIDER:'kilo',KILO_API_KEY:'test-dummy-key',MODEL_POLICY:'free-only',TOOLKIT_ENV_FILE:path.join(dir,'test.env'),TOOLKIT_PROVIDERS_FILE:path.join(dir,'providers.json')}});
  assert.equal(run('models').status,0);
  assert.notEqual(run('bench','--model','a,b','--tokens','1').status,0);
  assert.notEqual(run('bench','--model','paid').status,0);
  const r=run('bench','--model','a,b','--repeat','2');
  assert.equal(r.status,0,r.stderr.slice(-300));
  const raw=await fsp.readFile(path.join(dir,'team','benchmarks.json'),'utf8');
  assert.equal(JSON.parse(raw).length,4);
  assert.ok(!raw.includes('Private example'));
  const m=await modelState(dir,'kilo',[{id:'a'},{id:'b'}],true,suiteId(suite));
  assert.equal(route(['a','b'],'lead','',new Map(),false,m.profiles)[0],'b');
  await fsp.writeFile(hook,"global.fetch=async()=>{process.exit(7)}");
  const report=run('stats');
  assert.equal(report.status,0);
  assert.match(report.stdout,/2\/2/);
});

import {dashboard} from '../dashboard/server.mjs';
import {EventEmitter,once} from 'node:events';
test('dashboard: status, reports, offline controls, task lifecycle and stale actions',async t=>{
  const dir=await tmp('panel'), rt=path.join(dir,'.runtime'), report=path.join(dir,'team','reports','20261230-100000');
  await fsp.mkdir(rt,{recursive:true});
  await fsp.mkdir(report,{recursive:true});
  await fsp.writeFile(path.join(rt,'status.json'),JSON.stringify({reason:'waiting',at:Date.now()}));
  await fsp.writeFile(path.join(rt,'state.json'),JSON.stringify({done:['a'],secret:'never expose'}));
  await fsp.writeFile(path.join(report,'meta.json'),JSON.stringify({task:'sample'}));
  await fsp.writeFile(path.join(report,'handoff.md'),'summary');
  const fake=new EventEmitter();
  fake.kill=()=>setImmediate(()=>fake.emit('close',null));
  let args;
  const srv=dashboard(dir,dir,(_,a,opts)=>{args=a;assert.equal(opts.shell,false);return fake;});
  t.after(async()=>{srv.close();srv.closeAllConnections();await fsp.rm(dir,{recursive:true,force:true});});
  srv.listen(0,'127.0.0.1');await once(srv,'listening');
  const base='http://127.0.0.1:'+srv.address().port;
  const headers={'x-nomad':'dashboard','content-type':'application/json',origin:base};
  const get=async p=>(await fetch(base+p,{headers})).json();
  const post=async(data,h=headers)=>(await fetch(base+'/action',{headers:h,method:'POST',body:JSON.stringify(data)})).status;
  for(const p of ['/','/app.js','/style.css'])assert.equal((await fetch(base+p)).status,200);
  const state=await get('/state');
  assert.equal(state.idle.done,1);
  assert.ok(!JSON.stringify(state).includes('never expose'));
  assert.equal((await get('/report/'+state.recent[0].name)).text,'summary');
  assert.equal((await fetch(base+'/state')).status,403);
  assert.equal(await post({action:'pause',expected:false},{...headers,origin:'http://other.test'}),403);
  assert.equal(await post({action:'pause',expected:false}),200);
  assert.equal((await get('/state')).idle.paused,true);
  assert.equal(await post({action:'pause',expected:false}),409);
  assert.equal(await post({action:'resume',expected:true}),200);
  const body={action:'run',task:'--setup',tokens:5000,role:'lead'};
  assert.equal(await post({...body,tokens:-1}),400);
  assert.equal(await post(body),200);
  assert.equal(args.at(-1),' --setup');
  assert.equal(await post(body),409);
  assert.equal(await post({action:'stop',id:'old'}),409);
  assert.equal(await post({action:'stop',id:(await get('/state')).job.id}),200);
  await new Promise(r=>setImmediate(r));
  assert.equal((await get('/state')).job.status,'stopped');
});
