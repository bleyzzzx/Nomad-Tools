#!/usr/bin/env node
// Команда разработчиков: параллельные роли на бесплатных моделях Kilo Code (или OpenRouter).
// Папка игры: GAME_ROOT или папка, из которой запустили. Toolkit может лежать где угодно.
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertFreeModel, apiKey, chat, freeModelIds, pickModels, provider, providerName } from './llm.mjs';
import { createBudget,promptSize } from './budget.mjs';
import {suiteId} from './metrics.mjs';
import {readJson} from './portable.mjs';
import { modelState,handoff } from './portable.mjs';
import { catalog } from './llm.mjs';
import { route, outputLimit } from './routing.mjs';
import { buildContext } from './context.mjs';
import { ROLES, roleById } from './roles.mjs';
import { loadSkills, syncSkills, SKILLS, skillDir } from './skills.mjs';
import { loadWorld, renderWorld, learnFromReports } from './world.mjs';

const TOOLKIT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

function samePath(a, b) {
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

function looksLikeGame(dir) {
  try {
    const pkg = JSON.parse(fsSync.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return Boolean(pkg.name) && pkg.name !== 'nomad-tools';
  } catch {
    return false;
  }
}

export function resolveRoot(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.GAME_ROOT) return path.resolve(process.env.GAME_ROOT);
  const cwd = process.cwd();
  const parent = path.resolve(TOOLKIT, '..');
  if (looksLikeGame(cwd) && !samePath(cwd, TOOLKIT)) return cwd;
  if (looksLikeGame(parent)) return parent;
  const builtinExample = path.join(TOOLKIT, 'examples', 'hollow-choir');
  if (fsSync.existsSync(path.join(builtinExample, 'package.json'))) return builtinExample;
  return cwd;
}

function parseArgs(argv) {
  const opts = { task: null, models: [], roles: null, budget: 120000, out: null, game: null, setup: false, sync: false, latest: false, help: false, files: [], noWorld: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--setup') opts.setup = true;
    else if (a === '--no-world') opts.noWorld = true;
    else if (a === '--latest') opts.latest = true;
    else if (a === '--sync-skills' || a === '--sync') opts.sync = true;
    else if (a === '--game' || a === '-g') opts.game = argv[++i];
    else if (a === '--provider' || a === '-p') process.env.TEAM_PROVIDER = String(argv[++i] || 'kilo');
    else if (a === '--model' || a === '-m') opts.models.push(...String(argv[++i] || '').split(',').filter(Boolean));
    else if (a === '--roles') opts.roles = String(argv[++i] || '').split(',').filter(Boolean);
    else if (a === '--budget') opts.budget = Number(argv[++i]);
    else if (a === '--tokens') opts.tokens = Number(argv[++i]);
    else if (a === '--suite') opts.suite=path.resolve(argv[++i]);
    else if (a === '--vectors') opts.vectors = path.resolve(argv[++i]);
    else if (a === '--no-cache') opts.noCache=true;
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--files') opts.files.push(...String(argv[++i] || '').split(',').filter(Boolean));
    else rest.push(a);
  }
  opts.task = rest.join(' ').trim() || null;
  return opts;
}

const HELP = `Команда разработчиков на бесплатных моделях Kilo Code (по умолчанию) или OpenRouter.

Использование:
  node run.mjs team "что улучшить в игре"
  node run.mjs team "добавь систему оружия" --files src/entities
  node run.mjs team --setup                  проверить ключ, показать бесплатные модели, обновить скиллы
  node run.mjs team --sync-skills            обновить скиллы геймдева из gamedev-skills/awesome-gamedev-agent-skills
  node run.mjs team --sync-skills --latest   взять свежий main и переписать skills.lock.json

Флаги:
  -g, --game <dir>   папка проекта (по умолчанию GAME_ROOT, затем текущая папка, затем родительская папка toolkit, затем встроенное демо)
  -p, --provider kilo|openrouter   шлюз моделей (по умолчанию kilo)
  -m, --model <id>   конкретная модель (можно несколько через запятую)
      --roles a,b    только указанные роли: analyst, designer, lead, reviewer
      --files a,b    ограничить контекст этими путями
      --tokens N     общий бюджет запросов, включая повторы и память (500000)
      --suite FILE   учитывать результаты этого набора тестов
      --vectors FILE локальные векторы слов JSON (необязательно)
      --no-cache     не использовать историю моделей и кеш векторов
      --budget N     лимит символов контекста (по умолчанию 120000)
      --out dir      куда писать отчёты (по умолчанию <проект>/team/reports/<дата>)
      --no-world     не читать и не обновлять модель мира проекта (<проект>/team/world.json)
      --latest       при обновлении скиллов взять свежий main (по умолчанию — коммит из skills.lock.json)

Политика моделей задаётся MODEL_POLICY: free-only (по умолчанию), allow-list, allow-paid.
Модель сверяется с живым каталогом шлюза; файлы с секретами в контекст не попадают.
Внимание: код проекта отправляется на сторонний шлюз — не запускай на коде, который нельзя передавать наружу.
Отчёты: 01-analyst.md, 02-designer.md, plan.md, review.md, meta.json`;

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function reportSync(res, prefix = 'Скиллы обновлены') {
  const pin = res.pinned ? `коммит ${res.commit}` : 'ветка без пиннинга';
  console.log(`${prefix}: ${res.done.length}/${SKILLS.length} (${pin})`);
  if (res.errors.length) {
    console.warn(`ВНИМАНИЕ: не обновлено ${SKILLS.length - res.done.length} из ${SKILLS.length}, ошибок: ${res.errors.length}. Проблемные файлы не изменены.`);
    process.exitCode = 1;
  }
}

async function setup(opts) {
  apiKey();
  console.log(`Шлюз: ${provider().title} (${providerName()}), ключ найден.`);
  const free = await freeModelIds();
  console.log(`Бесплатных моделей в каталоге: ${free.length}`);
  console.log(free.map((m) => `  · ${m}`).join('\n'));
  console.log('Обновляю скиллы геймдева…');
  try {
    const res = await syncSkills(TOOLKIT, { latest: opts.latest });
    reportSync(res, `Скиллы в ${path.relative(TOOLKIT, skillDir(TOOLKIT)) || 'skills'}`);
  } catch (err) {
    console.warn(`ВНИМАНИЕ: скиллы не обновлены: ${err.message}`);
    process.exitCode = 1;
  }
  const picked = await pickModels(3, opts.models);
  for (const m of picked) await assertFreeModel(m);
  console.log(`Модели команды: ${picked.join(', ')}`);
  console.log(`Папка игры: ${resolveRoot(opts.game)}`);
  console.log('Готово. Запусти: node run.mjs team "задача"');
}

export async function runTeam(argv) {
  const opts = parseArgs(argv);
  if (opts.help || (!opts.task && !opts.setup && !opts.sync)) {
    console.log(HELP);
    if (!opts.task && !opts.setup && !opts.sync && !opts.help) process.exitCode = 1;
    return;
  }
  if (opts.setup) {
    await setup(opts);
    return;
  }
  if (opts.sync) {
    reportSync(await syncSkills(TOOLKIT, { latest: opts.latest }));
    return;
  }

  const ROOT = resolveRoot(opts.game);
  const budget=createBudget(opts.tokens);
  const models=await pickModels(opts.models.length||12,opts.models);
  const available=await catalog().catch(()=>[]);
  const byId=new Map(available.map(m=>[m.id,m]));
  const suite=opts.suite?suiteId(await readJson(opts.suite,null)):undefined;
  const state=await modelState(ROOT,providerName(),models.map(id=>byId.get(id)||{id}),!opts.noCache,suite);
  for (const m of models) await assertFreeModel(m);
  const roleIds = opts.roles || ['analyst', 'designer', 'lead', 'reviewer'];
  const roles = roleIds.map((id) => {
    const r = roleById(id);
    if (!r) throw new Error(`Неизвестная роль: ${id}. Доступны: analyst, designer, lead, reviewer`);
    return r;
  });

  const reportBase = ROOT === TOOLKIT ? path.join(TOOLKIT, 'reports') : path.join(ROOT, 'team', 'reports');
  const outDir = path.resolve(ROOT, opts.out || path.join(reportBase, stamp()));
  await fs.mkdir(outDir, { recursive: true });

  console.log(`Проект: ${ROOT}`);
  console.log(`Задача: ${opts.task}`);
  console.log(`Шлюз: ${provider().title}; модели: ${models.join(', ')}`);
  console.log('Собираю контекст проекта…');
  const ctx = await buildContext(ROOT, { vectors:opts.vectors,cache:!opts.noCache,task: opts.task, maxTotal: opts.budget, only: opts.files });
  console.log(`Контекст: ${ctx.files.length} файлов, ${Math.round(ctx.chars / 1000)} тыс. символов`);
  console.log(`Профиль: ${ctx.profileText.replace(/\n/g, ' | ')}`);
  console.log(`Внимание: текст этих файлов отправляется на сторонний шлюз ${provider().title} (${provider().base}). Не запускай на коде, который нельзя передавать наружу.`);
  if (ctx.skippedSecrets.length) console.log(`Пропущены файлы с секретами (${ctx.skippedSecrets.length}): ${ctx.skippedSecrets.join(', ')}`);
  if (ctx.redacted) console.log(`Секретных значений внутри кода скрыто: ${ctx.redacted}`);
  const world = opts.noWorld ? { facts: [] } : loadWorld(ROOT);
  const worldBlock = opts.noWorld ? '' : renderWorld(world);
  if (worldBlock) console.log(`Модель мира: ${world.facts.length} фактов из ${path.relative(ROOT, path.join(ROOT, 'team', 'world.json'))}`);

  const results = {};

  const failures=new Map(), runs=[];
  const runtime={failures,budget,record:state.record,profiles:state.profiles};
  const run = async (role, deps = {}) => {
    const skills = await loadSkills(ROOT, role.id, ctx.profile);
    const messages = [
      {
        role: 'system',
        content: [
          role.system,
          worldBlock &&
            `Модель мира проекта — факты прошлых прогонов. Опирайся на них, но если расходятся с кодом — верь коду:\n${worldBlock}`,
          skills && `Справочные скиллы (используй по делу):\n${skills}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
      {
        role: 'user',
        content: `${role.build(opts.task, ctx.text.slice(0,role.id==="reviewer"?32000:role.id==="designer"?48000:opts.budget), deps, ctx.profileText)}\n\nОтветь сразу готовым результатом на русском. Без рассуждений вслух, без вступлений и без пересказа задания.`,
      },
    ];
    const t0 = Date.now();

    const maxTokens=outputLimit[role.id] ?? 3000;
    const order=route(models,role.id,opts.task,failures,opts.models.length>0,state.profiles,promptSize(messages)+maxTokens);
    if(!order.length) throw Error('No model fits context, quota or cooldown');
    const res=await chat({messages,models:order,maxTokens,role:role.id,...runtime});
    runs.push({role:role.id,model:res.model,maxTokens,usage:res.usage,inputChars:messages.reduce((n,m)=>n+m.content.length,0)});

    const ms = Date.now() - t0;
    const head = `# ${role.title}\n\n- модель: \`${res.model}\`\n- время: ${(ms / 1000).toFixed(1)} с\n\n---\n\n`;
    console.log(`  ✓ ${role.title} — ${res.model} (${(ms / 1000).toFixed(1)} с)`);
    return { role, text: head + res.text, model: res.model };
  };

  const stage1 = roles.filter((r) => r.id === 'analyst' || r.id === 'designer');
  if (stage1.length) {
    console.log('Шаг 1: разбор кода и гейм-дизайн (параллельно)…');
    const settled = await Promise.allSettled(stage1.map((r) => run(r)));
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') results[s.value.role.id] = s.value;
      else console.error(`  ✗ ${stage1[i].title}: ${s.reason?.message || s.reason}`);
    });
    for (const key of Object.keys(results)) {
      const idx = key === 'analyst' ? '01-analyst' : '02-designer';
      await fs.writeFile(path.join(outDir, `${idx}.md`), results[key].text, 'utf8');
    }
  }

  if (roles.some((r) => r.id === 'lead')) {
    console.log('Шаг 2: сборка плана (техлид)…');
    try {
      const lead = await run(roleById('lead'), {
        analyst: results.analyst?.text,
        designer: results.designer?.text,
      });
      results.lead = lead;
      await fs.writeFile(path.join(outDir, 'plan.md'), lead.text, 'utf8');
    } catch (err) {
      console.error(`  ✗ техлид: ${err.message}`);
    }
  }

  if (roles.some((r) => r.id === 'reviewer')) {
    console.log('Шаг 3: ревью плана…');
    try {
      const review = await run(roleById('reviewer'), { plan: results.lead?.text });
      results.reviewer = review;
      await fs.writeFile(path.join(outDir, 'review.md'), review.text, 'utf8');
    } catch (err) {
      console.error(`  ✗ ревьюер: ${err.message}`);
    }
  }

  const summary=handoff(results);
  await fs.writeFile(path.join(outDir,'handoff.md'),[opts.task, ...runs.map(r=>r.role+' - '+r.model),summary].join('\n\n'),'utf8');
  const meta = { budget:budget.ledger, search:ctx.search, runs, failures:Object.fromEntries(failures), task: opts.task, root: ROOT, models, roles: roleIds, files: ctx.files, chars: ctx.chars, at: new Date().toISOString() };
  if (!opts.noWorld && Object.keys(results).length) {
    console.log('Шаг 4: обновляю модель мира проекта (обучение по отчётам)…');
    const reports = {
      'разбор аналитика': results.analyst?.text,
      'дизайн гейм-дизайнера': results.designer?.text,
      'план техлида': results.lead?.text,
      'ревью': results.reviewer?.text,
    };
    const learned = await learnFromReports(ROOT, reports, { models:route(models,"archivist",opts.task,failures,opts.models.length>0,state.profiles), runtime, source: `team:${path.basename(outDir)}`, log: console.log });
    meta.world = { added: learned.added, updated: learned.updated, repeated: learned.repeated, total: learned.total };
  }
  meta.failures=Object.fromEntries(failures);
  await state.save();
  console.log('Tokens (reported or reserved): '+budget.ledger.charged+'/'+budget.ledger.limit);
  await fs.writeFile(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

  if (!Object.keys(results).length) {
    console.error('Ни одна роль не ответила — бесплатные модели перегружены. Повтори запуск через минуту.');
    process.exitCode = 1;
    return;
  }

  console.log(`\nОтчёты: ${outDir}`);
  for (const f of await fs.readdir(outDir)) console.log(`  · ${f}`);
  if (results.lead) {
    console.log('\n--- План (фрагмент) ---');
    console.log(results.lead.text.split('\n').slice(5, 30).join('\n'));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runTeam(process.argv.slice(2)).catch((err) => {
    console.error(`Ошибка: ${err.message}`);
    process.exitCode = 1;
  });
}
