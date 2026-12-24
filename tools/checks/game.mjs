// Общие пути: папка игры и папка toolkit. Всё переопределяется переменными окружения.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOLKIT_DIR = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

export function gameDir() {
  if (process.env.GAME_DIR) return path.resolve(process.env.GAME_DIR);
  if (process.env.GAME_ROOT) return path.resolve(process.env.GAME_ROOT);
  const example = path.join(TOOLKIT_DIR, 'examples', 'hollow-choir');
  if (fs.existsSync(path.join(example, 'src'))) return example;
  return path.resolve(TOOLKIT_DIR, '..');
}

export function gameUrl() {
  return process.env.GAME_URL || 'http://127.0.0.1:3000';
}

export function modelsDir() {
  return process.env.GAME_MODELS_DIR || path.join(gameDir(), 'public', 'models');
}
