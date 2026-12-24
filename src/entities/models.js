import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const FILES = {
  enemy_rusher: 'models/enemy_rusher.glb',
  enemy_gunner: 'models/enemy_gunner.glb',
  w_blade: 'models/w_blade.glb',
  w_shotgun: 'models/w_shotgun.glb',
  w_plasma: 'models/w_plasma.glb',
  pickups: 'models/pickups.glb',
};

const scenes = new Map();

export async function loadModels(root) {
  const loader = new GLTFLoader();
  const base = root || (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
  await Promise.all(Object.entries(FILES).map(([key, file]) => new Promise((resolve) => {
    loader.load(
      base + file,
      (gltf) => {
        scenes.set(key, gltf.scene);
        resolve();
      },
      undefined,
      (error) => {
        console.warn('[модели] не удалось загрузить', file, error && error.message);
        resolve();
      },
    );
  })));
}

export function hasModel(key) {
  return scenes.has(key);
}

export function collect(key) {
  const source = scenes.get(key);
  if (!source) return null;
  const root = source.clone(true);
  root.updateMatrixWorld(true);
  const parts = new Map();
  root.traverse((o) => {
    if (o.isMesh) parts.set(o.name, o);
  });
  return { root, parts };
}

export function applyMaterials(root, byName, fallback) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material && o.material.name;
    const mat = byName[name];
    if (mat) o.material = mat;
    else if (fallback) o.material = fallback;
    o.castShadow = true;
    o.receiveShadow = true;
  });
}

export function pivotAt(parent, node, x, y, z) {
  if (!node) return null;
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  parent.add(pivot);
  parent.updateMatrixWorld(true);
  pivot.attach(node);
  return pivot;
}

export function recenter(mesh) {
  if (!mesh) return null;
  const geometry = mesh.geometry.clone();
  geometry.computeBoundingBox();
  const center = new THREE.Vector3();
  geometry.boundingBox.getCenter(center);
  geometry.translate(-center.x, -center.y, -center.z);
  mesh.geometry = geometry;
  mesh.position.add(center);
  return mesh;
}
