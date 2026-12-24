// Общие пути: папка игры и папка toolkit. Всё переопределяется переменными окружения.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOLKIT_DIR = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

function looksLikeGameDir(dir) {
  if (!fs.existsSync(path.join(dir, 'src')) || !fs.existsSync(path.join(dir, 'package.json'))) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return Boolean(pkg.name) && pkg.name !== 'nomad-tools';
  } catch {
    return false;
  }
}

export function gameDir() {
  if (process.env.GAME_DIR) return path.resolve(process.env.GAME_DIR);
  if (process.env.GAME_ROOT) return path.resolve(process.env.GAME_ROOT);
  const cwd = process.cwd();
  const parent = path.resolve(TOOLKIT_DIR, '..');
  for (const dir of [cwd, parent]) {
    if (path.resolve(dir) !== TOOLKIT_DIR && looksLikeGameDir(dir)) return dir;
  }
  const example = path.join(TOOLKIT_DIR, 'examples', 'hollow-choir');
  if (looksLikeGameDir(example)) return example;
  return parent;
}

export function gameUrl() {
  return process.env.GAME_URL || 'http://127.0.0.1:3000';
}

export function modelsDir() {
  return process.env.GAME_MODELS_DIR || path.join(gameDir(), 'public', 'models');
}
