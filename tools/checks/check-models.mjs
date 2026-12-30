// Проверка GLB-моделей: размеры, число мешей и треугольников. Платных зависимостей нет.
import fs from 'node:fs';
import path from 'node:path';
import { THREE } from './three.mjs';
const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
import { modelsDir } from './game.mjs';

const DEFAULT = ['enemy_rusher', 'enemy_gunner', 'w_blade', 'w_shotgun', 'w_plasma', 'pickups'];
const dir = modelsDir();
const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const files = requested.length ? requested : DEFAULT;

if (!fs.existsSync(dir)) {
  console.error(`Нет папки моделей: ${dir}. Укажи GAME_DIR или GAME_MODELS_DIR.`);
  process.exit(1);
}

const loader = new GLTFLoader();
let bad = 0;
for (const f of files) {
  const file = path.join(dir, f.endsWith('.glb') ? f : `${f}.glb`);
  if (!fs.existsSync(file)) {
    console.error(`${path.basename(file)}: файла нет`);
    bad++;
    continue;
  }
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new Promise((res, rej) => loader.parse(ab, '', res, rej));
  const names = [];
  let tris = 0;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o.isMesh) {
      names.push(o.name);
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
  });
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const size = box.getSize(new THREE.Vector3());
  console.log(
    path.basename(file).padEnd(20),
    'meshes=' + String(names.length).padEnd(3),
    'tris=' + String(Math.round(tris)).padEnd(5),
    'size=' + [size.x, size.y, size.z].map((v) => v.toFixed(2)).join('x'),
    '|',
    names.join(',')
  );
  if (!names.length) bad++;
}
process.exit(bad ? 1 : 0);
