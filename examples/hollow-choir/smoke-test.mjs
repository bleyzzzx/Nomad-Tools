// Сводная проверка проекта: модели, враги, оружие и логика настроек графики.
import { spawnSync } from 'node:child_process';

const checks = [
  { name: 'GLB-модели', file: 'tools/check-models.mjs' },
  { name: 'враги из GLB', file: 'tools/smoke-enemies.mjs' },
  { name: 'оружие из GLB', file: 'tools/smoke-weapons.mjs' },
];

let failed = 0;
for (const check of checks) {
  const res = spawnSync(process.execPath, [check.file], { encoding: 'utf8' });
  const ok = res.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${check.name} (${check.file})`);
  if (!ok) {
    const out = `${res.stdout || ''}${res.stderr || ''}`.trim().split('\n').slice(-6).join('\n');
    if (out) console.log(out);
  }
}

// Настройки графики: дефолты, клампы, кэп pixelRatio по DPR.
globalThis.localStorage = {
  _d: {},
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = v; },
};
globalThis.window = { devicePixelRatio: 1.25 };

try {
  const settings = await import('./src/core/settings.js');
  const defaults = settings.loadSettings();
  if (defaults.preset !== 'medium' || defaults.brightness !== 1) throw new Error('неверные дефолты');

  settings.saveSettings({ ...defaults, preset: 'ultra', brightness: 9, gamma: -3 });
  const loaded = settings.loadSettings();
  if (loaded.preset !== 'ultra' || loaded.brightness !== 2 || loaded.gamma !== 0.5) {
    throw new Error('клампы не сработали');
  }

  const quality = settings.qualityFor(loaded);
  if (quality.pixelRatio !== 1.25 || quality.shadows !== true) throw new Error('кэп pixelRatio неверен');

  loaded.preset = 'low';
  if (settings.qualityFor(loaded).shadows !== false) throw new Error('низкий пресет не отключает тени');

  console.log('✓ настройки графики (дефолты, клампы, пресеты)');
} catch (err) {
  failed++;
  console.log(`✗ настройки графики: ${err.message}`);
}

console.log(failed ? `\nПровалено проверок: ${failed}` : '\nВсе проверки пройдены.');
process.exit(failed ? 1 : 0);
