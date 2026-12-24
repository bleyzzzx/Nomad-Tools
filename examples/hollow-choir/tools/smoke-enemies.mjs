class ProgressEvent { constructor(type, init) { this.type = type; Object.assign(this, init); } }
globalThis.ProgressEvent = ProgressEvent;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => realFetch(typeof url === 'string' && !url.startsWith('http') ? 'http://127.0.0.1:3000' + url : url, opts);

const { loadModels } = await import('../src/entities/models.js');
await loadModels('http://127.0.0.1:3000/');

const THREE = await import('three');
const { EnemyManager } = await import('../src/entities/enemies.js');

const scene = new THREE.Scene();
const level = {
  spawnPoints: [[10, 0, 10], [-12, 0, 8]],
  colliders: [],
  pits: [],
  raycastWorld: () => null,
  clampMove: (p) => p,
  floorAt: () => 0,
  isSolid: () => false,
  resolveHorizontal: (p) => p,
};
level.resolveHorizontal = (pos) => pos;
level.floorHeight = () => 0;
level.lineOfSight = () => true;
level.segmentHits = () => false;
const player = { position: new THREE.Vector3(0, 0, 0) };
const audio = new Proxy({}, { get: () => () => {} });
const juice = new Proxy({}, { get: () => () => {} });
const projectiles = { spawn: () => ({}) };
const player2 = { position: new THREE.Vector3(0, 0, 0), hurt: () => {}, alive: true };
const manager = new EnemyManager({ scene, level, juice: juice, audio: audio, player: player2, projectiles: projectiles });
manager.startWave(1);
for (let i = 0; i < 400; i++) manager.update(0.033, i * 0.033);

let glbEnemies = 0, total = 0, pivots = 0;
scene.traverse((o) => {
  if (!o.isMesh) return;
  total++;
});
for (const e of manager.list) {
  total++;
  let hasMesh = false, hasArm = false, hasLeg = false;
  e.group.traverse((o) => { if (o.isMesh) hasMesh = true; if (o.isObject3D && (o.name || '').length) {} });
  if (hasMesh) glbEnemies++;
  if (e.arms.length >= 2) hasArm = true;
  if (e.legs.length >= 2) hasLeg = true;
  console.log(e.type, 'meshes=' + hasMesh, 'arms=' + e.arms.length, 'legs=' + e.legs.length,
    e.type === 'gunner' ? 'cannon=' + !!e.cannon : '');
}
console.log('scene meshes=' + total, 'enemies=' + manager.list.length, 'withGLB=' + glbEnemies);
