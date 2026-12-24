// Общие пути: папка игры и папка toolkit. Всё переопределяется переменными окружения.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOLKIT_DIR = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

export function gameDir() {
  return path.resolve(process.env.GAME_DIR || path.join(TOOLKIT_DIR, '..'));
}

export function gameUrl() {
  return process.env.GAME_URL || 'http://127.0.0.1:3000';
}

export function modelsDir() {
  return process.env.GAME_MODELS_DIR || path.join(gameDir(), 'public', 'models');
}
