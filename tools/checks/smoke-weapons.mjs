// Смоук-тест оружия: собирает Weapons на заглушках и проверяет меши, детали, дуло и вспышку.
// Нужен запущенный dev-сервер игры (GAME_URL, по умолчанию http://127.0.0.1:3000).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gameDir, gameUrl } from './game.mjs';

const DIR = gameDir();
const URL_BASE = gameUrl();
const imp = (rel) => import(pathToFileURL(path.join(DIR, rel)).href);

class ProgressEvent { constructor(type, init) { this.type = type; Object.assign(this, init); } }
globalThis.ProgressEvent = ProgressEvent;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) =>
  realFetch(typeof url === 'string' && !url.startsWith('http') ? URL_BASE + url : url, opts);

import { THREE } from './three.mjs';
const { loadModels } = await imp('src/entities/models.js');
await loadModels(`${URL_BASE}/`);


const { Weapons } = await imp('src/entities/weapons.js');

const camera = new THREE.PerspectiveCamera(75, 1.6, 0.05, 300);
const level = { raycastWorld: () => null, segmentHits: () => false };
const juice = new Proxy({}, { get: () => () => {} });
const audio = new Proxy({}, { get: () => () => {} });
const projectiles = { spawn: () => ({}) };
const ui = new Proxy({}, { get: () => () => {} });
const player = { position: new THREE.Vector3(), velocity: new THREE.Vector3(), alive: true, hurt: () => {} };

const w = new Weapons({ camera, level, juice, audio, projectiles, player, ui });
let ok = 0;
w.models.forEach((m, i) => {
  let meshes = 0;
  m.group.traverse((o) => { if (o.isMesh) meshes++; });
  const good = meshes > 0 && !!m.muzzle;
  if (good) ok++;
  console.log('slot', i, 'meshes=' + meshes, 'parts=' + Object.keys(m.parts).join(','),
    'muzzle=' + !!m.muzzle, 'flash=' + !!m.flash, good ? 'OK' : 'FAIL');
});
process.exitCode = ok === w.models.length ? 0 : 1;
