#!/usr/bin/env node
// Единая точка входа: node run.mjs <команда> [аргументы]
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTeam } from './tools/team/cli.mjs';
import { syncSkills, SKILLS } from './tools/team/skills.mjs';
import { runInstall } from './tools/install.mjs';
import { runKeys, runProvider } from './tools/team/keys.mjs';

const TOOLKIT = path.resolve(fileURLToPath(new URL('.', import.meta.url)));

const HELP = `Nomad-Tools — переносимый toolkit для разработки с ИИ-агентами

  node run.mjs install            установить всё в проект: скиллы, MCP-сервер, блок AGENTS.md (все агенты)
  node run.mjs install --help     флаги установщика (--target, --agents, --external, --force, --dry-run)
  node run.mjs keys [set|use|test]   ключи шлюзов (значения не выводятся), статус, проверка
  node run.mjs provider add <имя> --url <адрес>   свой OpenAI-совместимый шлюз (если нет встроенного)
  node run.mjs team "<задача>"     команда LLM-ролей (analyst → designer → lead → reviewer)
  node run.mjs team --setup        проверить ключ и бесплатные модели, обновить скиллы
  node run.mjs team --help         все флаги команды
  node run.mjs world               показать модель мира проекта (накопленные факты команды)
  node run.mjs world --add "тема | факт"   добавить факт; --forget "слово", --clear
  node run.mjs sync-skills [sha|ветка] [--latest]  обновить skills/ из репозитория скиллов
  node run.mjs dashboard           локальная панель Nomad и IdleAgents
  node run.mjs models              каталог разрешённых моделей шлюза
  node run.mjs bench --model a,b   сравнение моделей на одинаковом задании
  node run.mjs stats               локальная статистика без сети
  node run.mjs check:models        проверить GLB-модели игры
  node run.mjs smoke:enemies       смоук-тест врагов (нужен dev-сервер игры)
  node run.mjs smoke:weapons       смоук-тест оружия (нужен dev-сервер игры)
  node run.mjs self-test           проверить целостность toolkit

Переменные: GAME_ROOT / --game для команды, GAME_DIR для проверок, GAME_URL для смоук-тестов,
TEAM_PROVIDER=kilo|openrouter и ключи API в окружении или .env.`;

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log(HELP);
    return;
  }
  if(cmd==='dashboard') {
    const {runDashboard}=await import('./tools/dashboard/server.mjs');
    return runDashboard(rest);
  }
  if (['bench','models','stats'].includes(cmd)) {
    const {runBench}=await import('./tools/team/benchmark.mjs');
    return runBench(cmd,rest);
  }
  if (cmd === 'team') return runTeam(rest);
  if (cmd === 'install') {
    process.exitCode = await runInstall(rest);
    return;
  }
  if (cmd === 'keys') {
    process.exitCode = await runKeys(rest);
    return;
  }
  if (cmd === 'provider' || cmd === 'providers') {
    process.exitCode = await runProvider(rest);
    return;
  }
  if (cmd === 'sync-skills') {
    const latest = rest.includes('--latest');
    const ref = rest.find((a) => a !== '--latest') || '';
    const res = await syncSkills(TOOLKIT, { latest, ref });
    const pin = res.pinned ? `коммит ${res.commit}` : 'ветка без пиннинга';
    console.log(`Скиллы обновлены: ${res.done.length}/${SKILLS.length} (${pin})`);
    if (res.errors.length) {
      console.error(`ВНИМАНИЕ: не обновлено ${SKILLS.length - res.done.length} из ${SKILLS.length}, ошибок: ${res.errors.length}. Проблемные файлы не изменены.`);
      process.exitCode = 1;
    }
    return;
  }
  const script = {
    'check:models': 'tools/checks/check-models.mjs',
    'smoke:enemies': 'tools/checks/smoke-enemies.mjs',
    'smoke:weapons': 'tools/checks/smoke-weapons.mjs',
    'self-test': 'tools/checks/self-test.mjs',
    world: 'tools/team/world.mjs',
  }[cmd];
  if (!script) {
    console.error(`Неизвестная команда: ${cmd}\n`);
    console.log(HELP);
    process.exitCode = 1;
    return;
  }
  const res = spawnSync(process.execPath, [path.join(TOOLKIT, script), ...rest], {
    stdio: 'inherit',
    env: process.env,
  });
  process.exitCode = res.status ?? 1;
}

main().catch((err) => {
  console.error(`Ошибка: ${err.message}`);
  process.exitCode = 1;
});
