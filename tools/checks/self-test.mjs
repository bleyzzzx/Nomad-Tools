// Проверка переносимости toolkit: файлы на месте, three импортируется, CLI отвечает, пути резолвятся.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOOLKIT_DIR, gameDir, modelsDir } from './game.mjs';

const fails = [];
const warns = [];
const check = (ok, label) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`);
  if (!ok) fails.push(label);
};

const must = [
  'package.json',
  'run.mjs',
  '.env.example',
  'tools/team/cli.mjs',
  'tools/team/llm.mjs',
  'tools/team/roles.mjs',
  'tools/team/skills.mjs',
  'tools/team/context.mjs',
  'tools/team/world.mjs',
  'tools/checks/game.mjs',
  'tools/checks/check-models.mjs',
  'tools/checks/smoke-enemies.mjs',
  'tools/checks/smoke-weapons.mjs',
  'tools/install.mjs',
  'tools/team/keys.mjs',
  'mcp/server.mjs',
  'catalog/external.json',
  'providers.example.json',
  'KEY-TEMPLATES.md',
];
for (const rel of must) check(fs.existsSync(path.join(TOOLKIT_DIR, rel)), `файл ${rel}`);

const skills = (await fsp.readdir(path.join(TOOLKIT_DIR, 'skills')).catch(() => [])).filter((f) => f.endsWith('.md'));
check(skills.length >= 12, `скиллы: ${skills.length} .md в skills/`);

const forma = (await fsp.readdir(path.join(TOOLKIT_DIR, 'asset-sources', 'forma')).catch(() => [])).filter((f) => f.endsWith('.forma'));
check(forma.length > 0, `исходники моделей: ${forma.length} .forma в asset-sources/forma/`);

try {
  const THREE = await import('three');
  check(typeof THREE.Scene === 'function', `three импортируется (${THREE.REVISION})`);
} catch (err) {
  console.log(`WARN three не установлен (${err.message}) — выполни npm install; он нужен только для check:models`);
  warns.push('three не установлен (нужен только для check:models)');
}

// Ключ не требуется для импорта и справки.
try {
  await import('../team/llm.mjs');
  check(true, 'llm.mjs импортируется без ключа');
} catch (err) {
  check(false, `llm.mjs импортируется без ключа: ${err.message}`);
}

try {
  const { mergeFacts, renderWorld, parseFacts, emptyWorld } = await import('../team/world.mjs');
  const w = emptyWorld();
  const a = mergeFacts(w, parseFacts('- пути | Модели лежат в public/models и грузятся из models.js\n1. проверки | npm run build обязателен перед сдачей'));
  const b = mergeFacts(w, [{ topic: 'пути', fact: 'Модели лежат в public/models и грузятся из models.js' }]);
  const c = mergeFacts(w, [{ topic: 'пути', fact: 'Модели лежат в public/models/*.glb, загрузчик src/entities/models.js' }]);
  check(a.added === 2 && b.repeated === 1 && c.updated === 1 && w.facts.length === 2, 'world.mjs: слияние фактов (новый, повтор, обновление)');
  const r = renderWorld(w);
  check(/public\/models\/\*\.glb/.test(r) && !/лежат в public\/models и/.test(r), 'world.mjs: в промпт идёт обновлённый факт, старый вытеснен');
} catch (err) {
  check(false, `world.mjs работает: ${err.message}`);
}

const help = spawnSync(process.execPath, [path.join(TOOLKIT_DIR, 'tools/team/cli.mjs'), '--help'], { encoding: 'utf8' });
check(help.status === 0 && /Команда разработчиков/.test(help.stdout), 'cli.mjs --help отвечает');

const runHelp = spawnSync(process.execPath, [path.join(TOOLKIT_DIR, 'run.mjs'), '--help'], { encoding: 'utf8' });
check(runHelp.status === 0 && /Nomad-Tools/.test(runHelp.stdout), 'run.mjs --help отвечает');

const game = gameDir();
console.log(`     игра: ${game}`);
console.log(`     модели: ${modelsDir()}`);
if (!fs.existsSync(path.join(game, 'src'))) {
  warns.push(`в ${game} нет src/ — укажи GAME_DIR, если игра в другом месте`);
} else {
  check(fs.existsSync(path.join(game, 'src', 'entities', 'models.js')), 'src/entities/models.js игры найден');
}

const envFile = path.join(TOOLKIT_DIR, '.env');
console.log(`     .env: ${fs.existsSync(envFile) ? 'есть' : 'нет (скопируй .env.example)'}`);

console.log('');
if (warns.length) warns.forEach((w) => console.log(`WARN ${w}`));
if (fails.length) {
  console.log(`\nПровалено: ${fails.length}`);
  process.exit(1);
}
console.log('self-test пройден.');
