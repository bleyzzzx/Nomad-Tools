import * as THREE from 'three';
import { collect } from '../entities/models.js';
import { surface } from '../effects/textures.js';

const ARENA = 56;
const PIT = 7;

const PICKUP_DEFS = {
  hp: { color: 0xff4a3d, emissive: 0xff1d12, geom: () => new THREE.BoxGeometry(0.44, 0.44, 0.44) },
  armor: { color: 0xffc978, emissive: 0xff8a20, geom: () => new THREE.OctahedronGeometry(0.4, 0) },
  shells: { color: 0xffb347, emissive: 0xff7a18, geom: () => new THREE.CylinderGeometry(0.2, 0.2, 0.52, 8) },
  cells: { color: 0xb28cff, emissive: 0x7a3cff, geom: () => new THREE.BoxGeometry(0.3, 0.56, 0.3) },
};

// ---------- вспомогательные геометрии подборов (создаются один раз) ----------
const pickupAssets = {};
function pickupAsset(type) {
  if (!pickupAssets[type]) {
    const def = PICKUP_DEFS[type];
    const glb = collect('pickups');
    const part = glb && glb.parts.get(type);
    pickupAssets[type] = {
      geo: part ? part.geometry : def.geom(),
      mat: new THREE.MeshStandardMaterial({
        color: def.color,
        emissive: def.emissive,
        emissiveIntensity: 1.6,
        metalness: 0.5,
        roughness: 0.35,
      }),
    };
  }
  return pickupAssets[type];
}

export class Level {
  constructor(scene) {
    this.scene = scene;
    this.colliders = [];
    this.group = new THREE.Group();
    this.group.name = 'arena';
    scene.add(this.group);

    this.time = 0;
    this.pickups = [];
    this.lavaMat = null;
    this.energyMats = [];
    this.pitLight = null;
    this.tmpV = new THREE.Vector3();

    this.spawnPoints = [
      [10, 0, 10], [-10, 0, 10], [10, 0, -10], [-10, 0, -10],
      [0, 0, 13], [0, 0, -13], [13, 0, 0], [-13, 0, 0],
      [22, 0, 6], [-22, 0, -6], [9, 0, -21], [-9, 0, 21],
      [-19, 0, 4], [19, 0, -4],
    ];

    this.pickupSpots = [
      [11, 0, 5], [-11, 0, 5], [5, 0, 11], [-5, 0, -11],
      [19, 0, -8], [-19, 0, 8], [0, 0, 20], [0, 0, -20],
      [16, 0, 22], [-16, 0, -22], [24, 0, 14], [-24, 0, -14],
    ];

    this._materials();
    this._lights();
    this._buildArena();
    this._props();
    this.spawnPickups();
  }

  _materials() {
    // Средневековый антураж: тёсаный камень, тёмный гранит, бронза, кровь и адское пламя.
    this.matFloor = surface('stone', { repeat: [7, 7], color: 0xb3a795, metalness: 0.05, roughness: 0.94 });
    this.matWall = surface('stone', { repeat: [6, 2], color: 0x9a8f7e, metalness: 0.04, roughness: 0.96 });
    this.matConcrete = surface('stoneDark', { repeat: [6, 6], color: 0x8f8779, metalness: 0.05, roughness: 0.97 });
    this.matColumn = surface('stoneDark', { repeat: [2, 4], color: 0x8a8172, metalness: 0.05, roughness: 0.92 });
    this.matPlatform = surface('stone', { repeat: [3, 3], color: 0xa89b88, metalness: 0.05, roughness: 0.93 });
    this.matCrate = surface('bronze', { repeat: [2, 2], color: 0xa88a5c, metalness: 0.85, roughness: 0.62 });
    this.matIron = surface('metalDark', { repeat: [2, 2], color: 0x8a7f74, metalness: 0.9, roughness: 0.68 });
    this.matEnergy = surface('energy', {
      repeat: [1, 3], color: 0xffb070, metalness: 0.5, roughness: 0.32,
      emissive: 0xff5a10, emissiveIntensity: 2.4,
    });
    this.matEnergyWarm = surface('energy', {
      repeat: [1, 2], color: 0xffd0a0, metalness: 0.5, roughness: 0.4,
      emissive: 0xffa030, emissiveIntensity: 2.0,
    });
    this.matLava = surface('lava', {
      repeat: [3, 3], color: 0xffffff, metalness: 0.05, roughness: 0.55,
      emissive: 0xff5a10, emissiveIntensity: 2.6,
    });
    this.matBanner = new THREE.MeshStandardMaterial({
      color: 0x6b1210, roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide,
    });
    this.lavaMat = this.matLava;
    this.energyMats.push(this.matEnergy, this.matEnergyWarm);
  }

  _lights() {
    const hemi = new THREE.HemisphereLight(0x4a3a2c, 0x140b06, 0.55);
    this.group.add(hemi);

    const key = new THREE.DirectionalLight(0xffd9a8, 1.75);
    key.position.set(18, 34, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -34;
    key.shadow.camera.right = 34;
    key.shadow.camera.top = 34;
    key.shadow.camera.bottom = -34;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 90;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    this.group.add(key);
    this.keyLight = key;

    const rim = new THREE.DirectionalLight(0x8a4a2a, 0.55);
    rim.position.set(-20, 14, -24);
    this.group.add(rim);

    this.pitLight = new THREE.PointLight(0xff5a10, 55, 42, 2);
    this.pitLight.position.set(0, 2.2, 0);
    this.group.add(this.pitLight);

    const torchA = new THREE.PointLight(0xff9a3c, 26, 26, 2);
    torchA.position.set(-24, 5.5, -24);
    this.group.add(torchA);

    const torchB = new THREE.PointLight(0xff9a3c, 24, 26, 2);
    torchB.position.set(24, 5.5, 24);
    this.group.add(torchB);

    this.cyanA = torchA;
    this.cyanB = torchB;
  }

  // Пресет качества из настроек: тени, размер карты теней, туман.
  applyQuality(quality) {
    if (!quality) return;
    if (this.keyLight) {
      this.keyLight.castShadow = !!quality.shadows;
      const size = quality.shadowMap || 1024;
      if (this.keyLight.shadow.mapSize.x !== size) {
        this.keyLight.shadow.mapSize.set(size, size);
        if (this.keyLight.shadow.map) {
          this.keyLight.shadow.map.dispose();
          this.keyLight.shadow.map = null;
        }
      }
    }
    if (this.scene && this.scene.fog) this.scene.fog.density = quality.fog;
  }

  addBox({ x, y, z, w, h, d, mat, collide = true, cast = true }) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    if (collide) {
      this.colliders.push({
        minX: x - w / 2, maxX: x + w / 2,
        minY: y - h / 2, maxY: y + h / 2,
        minZ: z - d / 2, maxZ: z + d / 2,
        mesh,
      });
    }
    return mesh;
  }

  addStairs({ xStart, z, dirX = 1, steps, stepH, stepD, width, mat }) {
    for (let i = 0; i < steps; i++) {
      const top = (i + 1) * stepH;
      const cx = xStart + dirX * (i * stepD + stepD / 2);
      this.addBox({
        x: cx, y: top / 2, z,
        w: stepD + 0.02, h: top, d: width,
        mat, cast: i % 2 === 0,
      });
    }
  }

  // ---------------------------------------------------------- факелы и знамёна
  _props() {
    const flameMat = new THREE.MeshStandardMaterial({
      color: 0xffb057, emissive: 0xff6a10, emissiveIntensity: 3.2, roughness: 0.4,
    });
    const flameGeo = new THREE.ConeGeometry(0.17, 0.6, 6);
    const handleGeo = new THREE.CylinderGeometry(0.055, 0.075, 0.95, 6);
    const bowlGeo = new THREE.CylinderGeometry(0.16, 0.09, 0.18, 8);

    this.torches = [];
    const spots = [
      [-6.5, -27.2], [6.5, -27.2], [-27.2, -6.5], [-27.2, 6.5],
      [27.2, -6.5], [27.2, 6.5], [-6.5, 27.2], [6.5, 27.2],
    ];
    for (const [x, z] of spots) {
      const handle = new THREE.Mesh(handleGeo, this.matIron);
      handle.position.set(x, 4.3, z);
      handle.rotation.z = x === 0 ? 0 : 0.22 * Math.sign(x);
      this.group.add(handle);

      const bowl = new THREE.Mesh(bowlGeo, this.matCrate);
      bowl.position.set(x, 4.85, z);
      this.group.add(bowl);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(x, 5.2, z);
      flame.userData.phase = Math.random() * Math.PI * 2;
      this.group.add(flame);
      this.torches.push(flame);
    }

    // Тёплые источники: по одному на четверть арены, чтобы не терять FPS.
    this.torchLights = [];
    const lightSpots = [[-20, 5.6, -20], [20, 5.6, -20], [-20, 5.6, 20], [20, 5.6, 20]];
    for (const [x, y, z] of lightSpots) {
      const light = new THREE.PointLight(0xff8a30, 18, 26, 2);
      light.position.set(x, y, z);
      light.userData.phase = Math.random() * Math.PI * 2;
      this.group.add(light);
      this.torchLights.push(light);
    }

    // Знамёна ордена на северной стене
    for (const bx of [-20, -11, 11, 20]) {
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 4.6, 1, 1), this.matBanner);
      cloth.position.set(bx, 7.2, -26.9);
      cloth.castShadow = false;
      this.group.add(cloth);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), this.matIron);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(bx, 9.55, -26.85);
      this.group.add(rod);
      const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.42, 12), this.matEnergyWarm);
      emblem.position.set(bx, 7.9, -26.83);
      this.group.add(emblem);
    }
  }

  _buildArena() {
    const half = ARENA / 2;
    const fh = 1;

    // Пол с провалом в центре
    this.addBox({ x: 0, y: -fh / 2, z: -(PIT + (half - PIT) / 2), w: ARENA, h: fh, d: half - PIT, mat: this.matFloor });
    this.addBox({ x: 0, y: -fh / 2, z: PIT + (half - PIT) / 2, w: ARENA, h: fh, d: half - PIT, mat: this.matFloor });
    this.addBox({ x: -(PIT + (half - PIT) / 2), y: -fh / 2, z: 0, w: half - PIT, h: fh, d: PIT * 2, mat: this.matFloor });
    this.addBox({ x: PIT + (half - PIT) / 2, y: -fh / 2, z: 0, w: half - PIT, h: fh, d: PIT * 2, mat: this.matFloor });

    // Дно ямы и лава
    this.addBox({ x: 0, y: -1.55, z: 0, w: PIT * 2, h: 1.0, d: PIT * 2, mat: this.matConcrete, cast: false });
    const lavaGeo = new THREE.PlaneGeometry(PIT * 2 - 0.1, PIT * 2 - 0.1);
    const lava = new THREE.Mesh(lavaGeo, this.matLava);
    lava.rotation.x = -Math.PI / 2;
    lava.position.y = -1.02;
    lava.receiveShadow = false;
    this.group.add(lava);

    // Внешние стены
    const wallH = 11;
    this.addBox({ x: 0, y: wallH / 2, z: -half - 0.5, w: ARENA + 2, h: wallH, d: 1, mat: this.matWall });
    this.addBox({ x: 0, y: wallH / 2, z: half + 0.5, w: ARENA + 2, h: wallH, d: 1, mat: this.matWall });
    this.addBox({ x: -half - 0.5, y: wallH / 2, z: 0, w: 1, h: wallH, d: ARENA + 2, mat: this.matWall });
    this.addBox({ x: half + 0.5, y: wallH / 2, z: 0, w: 1, h: wallH, d: ARENA + 2, mat: this.matWall });

    // Колонны
    const columns = [
      [-13, 13], [13, -13], [-21, 0], [21, 0], [0, -21], [0, 21],
    ];
    for (const [cx, cz] of columns) {
      this.addBox({ x: cx, y: 4, z: cz, w: 2.6, h: 8, d: 2.6, mat: this.matColumn });
      this.addBox({ x: cx, y: 8.15, z: cz, w: 3.2, h: 0.3, d: 3.2, mat: this.matCrate, cast: true });
    }

    // Угловые платформы (верх на 3.0)
    this.addBox({ x: 18, y: 1.5, z: 18, w: 10, h: 3, d: 10, mat: this.matPlatform });
    this.addBox({ x: -18, y: 1.5, z: -18, w: 10, h: 3, d: 10, mat: this.matPlatform });
    this.addStairs({ xStart: 7.35, z: 18, dirX: 1, steps: 8, stepH: 0.375, stepD: 0.7, width: 4, mat: this.matCrate });
    this.addStairs({ xStart: -7.35, z: -18, dirX: -1, steps: 8, stepH: 0.375, stepD: 0.7, width: 4, mat: this.matCrate });

    // Балкон вдоль северной стены (верх на 3.2)
    this.addBox({ x: -3, y: 2.99, z: -24.5, w: 30, h: 0.4, d: 4, mat: this.matPlatform });
    this.addStairs({ xStart: 17.6, z: -24.5, dirX: -1, steps: 8, stepH: 0.4, stepD: 0.7, width: 4, mat: this.matCrate });
    // Ограждение балкона
    this.addBox({ x: -3, y: 3.8, z: -22.4, w: 30, h: 1.2, d: 0.14, mat: this.matCrate, cast: false });
    for (const sx of [-16, -8, 0, 8]) {
      this.addBox({ x: sx, y: 1.55, z: -22.6, w: 0.4, h: 3.1, d: 0.4, mat: this.matColumn });
    }

    // Укрытия
    const crates = [
      [8, 6, 2, 1.6, 2], [-8, -6, 2, 1.6, 2], [16, -8, 2.4, 1.2, 2.4],
      [-16, 8, 2.4, 1.2, 2.4], [0, -12, 3, 1.8, 1.6], [0, 12, 3, 1.8, 1.6],
      [22, 10, 2, 1.4, 2], [-22, -10, 2, 1.4, 2],
    ];
    for (const [x, z, w, h, d] of crates) {
      this.addBox({ x, y: h / 2, z, w, h, d, mat: this.matCrate });
      this.addBox({ x, y: h + 0.06, z, w: w + 0.12, h: 0.12, d: d + 0.12, mat: this.matColumn, cast: false });
    }

    // Энергоколонны у стен
    const pylons = [[0, -27], [0, 27], [-27, 0], [27, 0]];
    for (const [x, z] of pylons) {
      this.addBox({ x, y: 3.5, z, w: 1.3, h: 7, d: 1.3, mat: this.matEnergy });
      this.addBox({ x, y: 7.1, z, w: 2, h: 0.3, d: 2, mat: this.matColumn });
    }

    // Трубы по стенам (декор без коллизии)
    const pipeGeo = new THREE.CylinderGeometry(0.22, 0.22, 40, 10);
    for (let i = 0; i < 4; i++) {
      const pipe = new THREE.Mesh(pipeGeo, this.matColumn);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, 8.6, -27.2 + i * 0.02);
      pipe.castShadow = false;
      if (i === 0) this.group.add(pipe);
    }
    const pipe2 = new THREE.Mesh(pipeGeo, this.matColumn);
    pipe2.rotation.x = Math.PI / 2;
    pipe2.position.set(-27.2, 8.2, 0);
    this.group.add(pipe2);

    // Логотип-панель на холодной стене
    this.addBox({ x: 0, y: 6.5, z: -27.9, w: 12, h: 3.4, d: 0.2, mat: this.matEnergyWarm, collide: false, cast: false });
  }

  // --------------------------------------------------------- подборы
  spawnPickups() {
    this._clearPickups();
    const types = ['hp', 'hp', 'armor', 'shells', 'shells', 'cells', 'hp', 'armor'];
    const spots = this.pickupSpots.slice();
    for (let i = spots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    for (let i = 0; i < Math.min(7, spots.length); i++) {
      const [x, , z] = spots[i];
      const type = types[i % types.length];
      const asset = pickupAsset(type);
      const mesh = new THREE.Mesh(asset.geo, asset.mat);
      mesh.position.set(x, 0.85, z);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.pickups.push({ type, mesh, baseY: 0.85, phase: Math.random() * Math.PI * 2, alive: true });
    }
  }

  _clearPickups() {
    for (const p of this.pickups) {
      this.group.remove(p.mesh);
    }
    this.pickups.length = 0;
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    if (this.lavaMat && this.lavaMat.map) {
      this.lavaMat.map.offset.x = Math.sin(t * 0.12) * 0.04;
      this.lavaMat.map.offset.y = Math.cos(t * 0.09) * 0.04;
    }
    if (this.pitLight) this.pitLight.intensity = 48 + Math.sin(t * 5.2) * 8 + Math.sin(t * 13.7) * 3;
    if (this.cyanA) this.cyanA.intensity = 26 + Math.sin(t * 2.3) * 5;
    if (this.cyanB) this.cyanB.intensity = 24 + Math.sin(t * 1.7 + 2) * 5;
    if (this.torchLights) {
      for (const light of this.torchLights) {
        const ph = light.userData.phase;
        light.intensity = 16 + Math.sin(t * 7.3 + ph) * 3.2 + Math.sin(t * 17.1 + ph * 2) * 1.6;
      }
    }
    if (this.torches) {
      for (const flame of this.torches) {
        const ph = flame.userData.phase;
        const pulse = 0.86 + Math.sin(t * 11 + ph) * 0.14 + Math.sin(t * 23 + ph) * 0.06;
        flame.scale.set(pulse, 0.9 + pulse * 0.28, pulse);
        flame.rotation.y = t * 1.6 + ph;
      }
    }
    for (let i = 0; i < this.energyMats.length; i++) {
      this.energyMats[i].emissiveIntensity = 1.8 + Math.sin(t * 2.6 + i * 1.7) * 0.5;
    }
    for (const p of this.pickups) {
      if (!p.alive) continue;
      p.mesh.rotation.y += dt * 2.1;
      p.mesh.position.y = p.baseY + Math.sin(t * 2.6 + p.phase) * 0.13;
    }
  }

  updatePickups(dt, player, onPickup) {
    if (!player || !player.alive) return;
    for (const p of this.pickups) {
      if (!p.alive) continue;
      const dx = p.mesh.position.x - player.position.x;
      const dz = p.mesh.position.z - player.position.z;
      const dy = p.mesh.position.y - (player.position.y + 0.9);
      if (dx * dx + dz * dz < 1.5 && Math.abs(dy) < 1.8) {
        p.alive = false;
        p.mesh.visible = false;
        onPickup(p.type, p.mesh.position);
      }
    }
  }

  isInLava(pos) {
    return Math.abs(pos.x) < PIT && Math.abs(pos.z) < PIT && pos.y < -0.35;
  }

  // ---------------------------------------------------------- коллизии
  resolveHorizontal(pos, radius, feetY, height) {
    for (let pass = 0; pass < 2; pass++) {
      for (const b of this.colliders) {
        if (b.maxY <= feetY + 0.62) continue;
        if (b.minY >= feetY + height) continue;
        const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 < 1e-7) {
          const toMinX = pos.x - b.minX;
          const toMaxX = b.maxX - pos.x;
          const toMinZ = pos.z - b.minZ;
          const toMaxZ = b.maxZ - pos.z;
          const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
          if (m === toMinX) pos.x = b.minX - radius;
          else if (m === toMaxX) pos.x = b.maxX + radius;
          else if (m === toMinZ) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
          continue;
        }
        const dist = Math.sqrt(d2);
        pos.x = cx + (dx / dist) * radius;
        pos.z = cz + (dz / dist) * radius;
      }
    }
  }

  floorHeight(x, z, radius, feetY) {
    let best = -50;
    for (const b of this.colliders) {
      if (b.maxY > feetY + 0.62) continue;
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz <= radius * radius) {
        if (b.maxY > best) best = b.maxY;
      }
    }
    return best;
  }

  raycastWorld(origin, dir, maxDist) {
    let bestT = maxDist;
    let best = null;
    for (const b of this.colliders) {
      let tmin = 0;
      let tmax = bestT;
      let nx = 0, ny = 0, nz = 0;
      let hit = true;

      // X
      if (Math.abs(dir.x) < 1e-8) {
        if (origin.x < b.minX || origin.x > b.maxX) hit = false;
      } else {
        let t1 = (b.minX - origin.x) / dir.x;
        let t2 = (b.maxX - origin.x) / dir.x;
        let sign = -1;
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sign = 1; }
        if (t1 > tmin) { tmin = t1; nx = sign; ny = 0; nz = 0; }
        if (t2 < tmax) tmax = t2;
      }
      // Y
      if (hit) {
        if (Math.abs(dir.y) < 1e-8) {
          if (origin.y < b.minY || origin.y > b.maxY) hit = false;
        } else {
          let t1 = (b.minY - origin.y) / dir.y;
          let t2 = (b.maxY - origin.y) / dir.y;
          let sign = -1;
          if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sign = 1; }
          if (t1 > tmin) { tmin = t1; nx = 0; ny = sign; nz = 0; }
          if (t2 < tmax) tmax = t2;
        }
      }
      // Z
      if (hit) {
        if (Math.abs(dir.z) < 1e-8) {
          if (origin.z < b.minZ || origin.z > b.maxZ) hit = false;
        } else {
          let t1 = (b.minZ - origin.z) / dir.z;
          let t2 = (b.maxZ - origin.z) / dir.z;
          let sign = -1;
          if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sign = 1; }
          if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = sign; }
          if (t2 < tmax) tmax = t2;
        }
      }
      if (!hit || tmin > tmax || tmin <= 0) continue;
      if (tmin < bestT) {
        bestT = tmin;
        best = {
          dist: tmin,
          point: new THREE.Vector3(
            origin.x + dir.x * tmin,
            origin.y + dir.y * tmin,
            origin.z + dir.z * tmin
          ),
          normal: new THREE.Vector3(nx, ny, nz),
          mesh: b.mesh,
        };
      }
    }
    return best;
  }

  dispose() {
    this.group.traverse((obj) => {
      if (obj.isMesh && obj.geometry) obj.geometry.dispose();
    });
    this.scene.remove(this.group);
    this.colliders.length = 0;
    this.pickups.length = 0;
  }
}
