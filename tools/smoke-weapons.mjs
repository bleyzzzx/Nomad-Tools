class ProgressEvent { constructor(type, init) { this.type = type; Object.assign(this, init); } }
globalThis.ProgressEvent = ProgressEvent;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => realFetch(typeof url === 'string' && !url.startsWith('http') ? 'http://127.0.0.1:3000' + url : url, opts);

const { loadModels } = await import('../src/entities/models.js');
await loadModels('http://127.0.0.1:3000/');

const THREE = await import('three');
const { Weapons } = await import('../src/entities/weapons.js');

const camera = new THREE.PerspectiveCamera(75, 1.6, 0.05, 300);
const level = { raycastWorld: () => null, segmentHits: () => false };
const juice = new Proxy({}, { get: () => () => {} });
const audio = new Proxy({}, { get: () => () => {} });
const projectiles = { spawn: () => ({}) };
const ui = new Proxy({}, { get: () => () => {} });
const player = { position: new THREE.Vector3(), velocity: new THREE.Vector3(), alive: true, hurt: () => {} };

const w = new Weapons({ camera, level, juice, audio, projectiles, player, ui });
w.models.forEach((m, i) => {
  let meshes = 0;
  m.group.traverse((o) => { if (o.isMesh) meshes++; });
  console.log('slot', i, 'meshes=' + meshes, 'parts=' + Object.keys(m.parts).join(','),
    'muzzle=' + !!m.muzzle, 'flash=' + !!m.flash);
});
