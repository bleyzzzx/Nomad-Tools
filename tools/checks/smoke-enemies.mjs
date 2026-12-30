// Смоук-тест врагов: поднимает EnemyManager на заглушках и смотрит, что GLB-модели реально собрались.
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


const { EnemyManager } = await imp('src/entities/enemies.js');

const scene = new THREE.Scene();
const level = {
  spawnPoints: [[10, 0, 10], [-12, 0, 8]],
  colliders: [],
  pits: [],
  raycastWorld: () => null,
  clampMove: (p) => p,
  floorAt: () => 0,
  isSolid: () => false,
};
level.resolveHorizontal = (pos) => pos;
level.floorHeight = () => 0;
level.lineOfSight = () => true;
level.segmentHits = () => false;
const audio = new Proxy({}, { get: () => () => {} });
const juice = new Proxy({}, { get: () => () => {} });
const projectiles = { spawn: () => ({}) };
const player = { position: new THREE.Vector3(0, 0, 0), hurt: () => {}, alive: true };
const manager = new EnemyManager({ scene, level, juice, audio, player, projectiles });
manager.startWave(1);
for (let i = 0; i < 400; i++) manager.update(0.033, i * 0.033);

let glbEnemies = 0, total = 0;
scene.traverse((o) => {
  if (o.isMesh) total++;
});
for (const e of manager.list) {
  total++;
  let hasMesh = false;
  e.group.traverse((o) => { if (o.isMesh) hasMesh = true; });
  if (hasMesh) glbEnemies++;
  console.log(e.type, 'meshes=' + hasMesh, 'arms=' + (e.arms?.length ?? 0), 'legs=' + (e.legs?.length ?? 0),
    e.type === 'gunner' ? 'cannon=' + !!e.cannon : '');
}
console.log('scene meshes=' + total, 'enemies=' + manager.list.length, 'withGLB=' + glbEnemies);
process.exitCode = manager.list.length > 0 && glbEnemies > 0 ? 0 : 1;
