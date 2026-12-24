import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const files = ['enemy_rusher','enemy_gunner','w_blade','w_shotgun','w_plasma','pickups'];
const loader = new GLTFLoader();
let bad = 0;
for (const f of files) {
  const buf = fs.readFileSync('public/models/' + f + '.glb');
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
  console.log(f.padEnd(14), 'meshes=' + String(names.length).padEnd(3), 'tris=' + String(Math.round(tris)).padEnd(5),
    'size=' + [size.x, size.y, size.z].map((v) => v.toFixed(2)).join('x'), '|', names.join(','));
  if (!names.length) bad++;
}
process.exit(bad ? 1 : 0);
