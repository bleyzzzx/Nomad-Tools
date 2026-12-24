import * as THREE from 'three';
import { collect, applyMaterials, pivotAt } from './models.js';

let ASSETS = null;
function assets() {
  if (ASSETS) return ASSETS;
  ASSETS = {
    torso: new THREE.BoxGeometry(0.78, 0.9, 0.5),
    chest: new THREE.BoxGeometry(0.64, 0.3, 0.54),
    torsoSlim: new THREE.BoxGeometry(0.6, 1.0, 0.44),
    head: new THREE.BoxGeometry(0.42, 0.34, 0.42),
    visor: new THREE.BoxGeometry(0.34, 0.085, 0.06),
    shoulder: new THREE.BoxGeometry(0.26, 0.22, 0.3),
    arm: new THREE.BoxGeometry(0.16, 0.62, 0.16),
    hand: new THREE.BoxGeometry(0.16, 0.14, 0.16),
    thigh: new THREE.BoxGeometry(0.2, 0.44, 0.22),
    shin: new THREE.BoxGeometry(0.17, 0.4, 0.19),
    foot: new THREE.BoxGeometry(0.2, 0.12, 0.3),
    spike: new THREE.ConeGeometry(0.075, 0.36, 6),
    cannon: new THREE.CylinderGeometry(0.09, 0.12, 0.52, 10),
    cannonRing: new THREE.TorusGeometry(0.1, 0.026, 6, 12),
    core: new THREE.SphereGeometry(0.09, 8, 6),
    pack: new THREE.BoxGeometry(0.5, 0.55, 0.26),
  };
  return ASSETS;
}

const TYPES = {
  rusher: {
    hp: 70, speed: 6.2, radius: 0.52, height: 2.1,
    visor: 0xff3b2a, body: 0x4b525a, accent: 0x2a2f35,
  },
  gunner: {
    hp: 52, speed: 3.7, radius: 0.5, height: 2.32,
    visor: 0xffa53c, body: 0x3f4750, accent: 0x232b31,
  },
};

function raySphere(origin, dir, cx, cy, cz, r) {
  const ox = origin.x - cx;
  const oy = origin.y - cy;
  const oz = origin.z - cz;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t = -b - sq;
  return t > 0 ? t : null;
}

class Enemy {
  constructor({ type, scene, level, juice, audio, position, wave }) {
    this.type = type;
    this.def = TYPES[type];
    this.scene = scene;
    this.level = level;
    this.juice = juice;
    this.audio = audio;

    this.position = position.clone();
    this.position.y = 0;
    this.velocity = new THREE.Vector3();
    this.radius = this.def.radius;
    this.height = this.def.height;
    this.centerHeight = this.height * 0.55;

    this.hp = Math.round(this.def.hp + (wave - 1) * 7);
    this.maxHp = this.hp;
    this.alive = true;
    this.time = Math.random() * 10;
    this.walkPhase = Math.random() * Math.PI * 2;
    this.flashT = 0;
    this.attackCd = 0.6 + Math.random() * 0.8;
    this.windup = 0;
    this.lunge = 0;
    this.lungeCd = 1.5 + Math.random();
    this.strafeDir = Math.random() > 0.5 ? 1 : -1;
    this.strafeTimer = 1 + Math.random() * 1.5;
    this.deadTimer = 0;
    this._dirV = new THREE.Vector3();
    this._eye = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._aim = new THREE.Vector3();
    this._muzzle = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);

    this.group = new THREE.Group();
    this.group.position.copy(this.position);
    scene.add(this.group);

    this.matBody = new THREE.MeshStandardMaterial({
      color: this.def.body, metalness: 0.9, roughness: 0.42,
    });
    this.matTrim = new THREE.MeshStandardMaterial({
      color: this.def.accent, metalness: 0.75, roughness: 0.62,
    });
    this.matVisor = new THREE.MeshStandardMaterial({
      color: 0x080808, emissive: this.def.visor, emissiveIntensity: 2.4,
      metalness: 0.3, roughness: 0.3,
    });
    this.matGlow = new THREE.MeshStandardMaterial({
      color: 0x0a0505, emissive: this.def.visor, emissiveIntensity: 1.6,
      metalness: 0.2, roughness: 0.4,
    });

    this.legs = [];
    this.arms = [];
    this._build();
  }

  _part(geo, mat, x, y, z, parent) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    (parent || this.group).add(m);
    return m;
  }

  _buildFromModel() {
    const glb = collect('enemy_' + this.type);
    if (!glb) return false;

    applyMaterials(glb.root, {
      body: this.matBody,
      trim: this.matTrim,
      visor: this.matVisor,
      glow: this.matGlow,
    }, this.matBody);
    this.group.add(glb.root);
    this.group.updateMatrixWorld(true);

    const parts = glb.parts;
    const isRusher = this.type === 'rusher';
    const armX = isRusher ? 0.54 : 0.44;
    const armY = isRusher ? 1.44 : 1.58;
    const legX = isRusher ? 0.2 : 0.19;
    const legY = isRusher ? 0.82 : 0.86;

    const armL = pivotAt(this.group, parts.get('armL'), -armX, armY, 0);
    const armR = pivotAt(this.group, parts.get('armR'), armX, armY, 0);
    if (armL) this.arms.push(armL);
    if (armR) this.arms.push(armR);
    const legL = pivotAt(this.group, parts.get('legL'), -legX, legY, 0);
    const legR = pivotAt(this.group, parts.get('legR'), legX, legY, 0);
    if (legL) this.legs.push(legL);
    if (legR) this.legs.push(legR);

    if (!isRusher) {
      this.cannon = parts.get('cannon') || null;
      this.cannonRing = parts.get('ring') || null;
      this.cannonArm = armR;
      if (armR) {
        armR.updateMatrixWorld(true);
        if (this.cannon) armR.attach(this.cannon);
        if (this.cannonRing) armR.attach(this.cannonRing);
      }
    }
    return true;
  }

  _build() {
    if (this._buildFromModel()) return;
    const a = assets();
    const isRusher = this.type === 'rusher';

    if (isRusher) {
      this._part(a.torso, this.matBody, 0, 1.25, 0);
      this._part(a.chest, this.matTrim, 0, 1.63, 0.02);
      const core = this._part(a.core, this.matGlow, 0, 1.5, 0.26);
      core.scale.set(1.1, 1.1, 0.6);
      this._part(a.head, this.matBody, 0, 1.92, 0.02);
      this._part(a.visor, this.matVisor, 0, 1.94, 0.23);

      for (const sx of [-1, 1]) {
        this._part(a.shoulder, this.matTrim, sx * 0.54, 1.5, 0);
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.54, 1.46, 0);
        this.group.add(pivot);
        this._part(a.arm, this.matBody, 0, -0.3, 0, pivot);
        this._part(a.hand, this.matTrim, 0, -0.64, 0, pivot);
        this.arms.push(pivot);
      }

      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.2, 0.82, 0);
        this.group.add(pivot);
        this._part(a.thigh, this.matTrim, 0, -0.2, 0, pivot);
        this._part(a.shin, this.matBody, 0, -0.6, 0.01, pivot);
        this._part(a.foot, this.matTrim, 0, -0.82, 0.07, pivot);
        this.legs.push(pivot);
      }

      for (let i = 0; i < 3; i++) {
        const spike = this._part(a.spike, this.matTrim, (i - 1) * 0.24, 1.72 - i * 0.06, -0.3);
        spike.rotation.x = -1.15;
        spike.rotation.z = (i - 1) * 0.15;
      }
    } else {
      this._part(a.pack, this.matTrim, 0, 1.35, -0.28);
      this._part(a.torsoSlim, this.matBody, 0, 1.35, 0);
      this._part(a.chest, this.matTrim, 0, 1.72, 0.02);
      this._part(a.head, this.matBody, 0, 2.0, 0.02);
      this._part(a.visor, this.matVisor, 0, 2.02, 0.23);
      const core = this._part(a.core, this.matGlow, 0, 1.55, 0.24);
      core.scale.set(1, 1, 0.6);

      for (const sx of [-1, 1]) {
        this._part(a.shoulder, this.matTrim, sx * 0.44, 1.62, 0);
      }

      // Левая рука
      const armL = new THREE.Group();
      armL.position.set(-0.44, 1.58, 0);
      this.group.add(armL);
      this._part(a.arm, this.matBody, 0, -0.3, 0, armL);
      this._part(a.hand, this.matTrim, 0, -0.64, 0, armL);
      this.arms.push(armL);

      // Правая рука — плазменная пушка
      const armR = new THREE.Group();
      armR.position.set(0.44, 1.58, 0);
      this.group.add(armR);
      const cannon = this._part(a.cannon, this.matTrim, 0, -0.18, 0.24, armR);
      cannon.rotation.x = Math.PI / 2;
      const ring = this._part(a.cannonRing, this.matGlow, 0, -0.18, 0.48, armR);
      this._part(a.hand, this.matBody, 0, -0.16, 0.04, armR);
      this.arms.push(armR);
      this.cannon = cannon;
      this.cannonRing = ring;
      this.cannonArm = armR;

      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.19, 0.88, 0);
        this.group.add(pivot);
        this._part(a.thigh, this.matTrim, 0, -0.22, 0, pivot);
        this._part(a.shin, this.matBody, 0, -0.65, 0.01, pivot);
        this._part(a.foot, this.matTrim, 0, -0.86, 0.07, pivot);
        this.legs.push(pivot);
      }
    }
  }

  damage(amount, point, dir, opts = {}) {
    if (!this.alive) return false;
    const mult = opts.head ? 2 : 1;
    this.hp -= amount * mult;
    this.flashT = 0.11;
    if (dir) {
      const kb = (opts.knockback || 3) * (opts.head ? 1.2 : 1);
      this.velocity.x += dir.x * kb;
      this.velocity.z += dir.z * kb;
    }
    if (opts.head) this.juice.spawnSparks(point, this.juice._tmpA.set(0, 1, 0), 16, this.def.visor, 8);
    if (this.hp <= 0) {
      this.die();
      return true;
    }
    return false;
  }

  die() {
    if (!this.alive) return;
    this.alive = false;
    this.group.visible = false;
    const center = new THREE.Vector3(this.position.x, this.position.y + this.centerHeight, this.position.z);
    this.juice.spawnDebris(center, 26, [this.def.visor, 0xffffff, 0x8fa1ad], 8);
    this.juice.flash(center, this.def.visor, 26, 0.14);
    this.juice.addTrauma(0.08);
    this.audio.enemyDeath();
  }

  _move(dt, dir, speed) {
    this.velocity.x += (dir.x * speed - this.velocity.x) * Math.min(1, dt * 9);
    this.velocity.z += (dir.z * speed - this.velocity.z) * Math.min(1, dt * 9);
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.level.resolveHorizontal(this.position, this.radius, this.position.y, this.height);
    const floor = this.level.floorHeight(this.position.x, this.position.z, this.radius * 0.9, this.position.y + 0.05);
    if (floor > -20) {
      this.position.y += (floor - this.position.y) * Math.min(1, dt * 16);
    }
    this.group.position.copy(this.position);
  }

  _avoidPit(dir) {
    const px = this.position.x;
    const pz = this.position.z;
    const nx = px + dir.x * 1.6;
    const nz = pz + dir.z * 1.6;
    if (Math.abs(nx) < 8.6 && Math.abs(nz) < 8.6) {
      const len = Math.hypot(px, pz) || 1;
      dir.x += (px / len) * 1.4;
      dir.z += (pz / len) * 1.4;
      dir.normalize();
    }
    return dir;
  }

  update(dt, ctx) {
    if (!this.alive) return;
    this.time += dt;
    this.flashT = Math.max(0, this.flashT - dt);
    this.matBody.emissive.setHex(this.flashT > 0 ? 0xffffff : 0x000000);
    this.matBody.emissiveIntensity = this.flashT > 0 ? 1.4 : 0;

    const player = ctx.player;
    const dx = player.position.x - this.position.x;
    const dz = player.position.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const inv = 1 / (dist || 1);
    const dir = this._dirV.set(dx * inv, 0, dz * inv);

    this.group.rotation.y = Math.atan2(dx, dz);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.lungeCd = Math.max(0, this.lungeCd - dt);

    if (this.type === 'rusher') {
      this._updateRusher(dt, dir, dist, player, ctx);
    } else {
      this._updateGunner(dt, dir, dist, player, ctx);
    }

    // Анимация ходьбы
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.walkPhase += dt * (2.2 + speed * 1.4);
    const stride = Math.sin(this.walkPhase);
    if (this.legs[0]) this.legs[0].rotation.x = stride * 0.72;
    if (this.legs[1]) this.legs[1].rotation.x = -stride * 0.72;
    if (this.arms[0]) this.arms[0].rotation.x = -stride * 0.45;
    if (this.arms[1] && this.type === 'rusher') this.arms[1].rotation.x = stride * 0.45;

    // Вибрация и свечение
    const base = 2.2;
    this.matVisor.emissiveIntensity = base + Math.sin(this.time * 5) * 0.5 + (this.windup > 0 ? 1.6 : 0);
    if (this.cannonRing) {
      this.cannonRing.material.emissiveIntensity = 1.4 + (this.windup > 0 ? 2.4 : 0);
    }
  }

  _updateRusher(dt, dir, dist, player, ctx) {
    this._avoidPit(dir);

    if (this.windup > 0) {
      this.windup -= dt;
      if (this.arms[1]) this.arms[1].rotation.x = -1.5;
      if (this.windup <= 0) {
        if (dist < 3.1) {
          player.damage(13, this.position);
          const push = new THREE.Vector3(dir.x, 0, dir.z).multiplyScalar(5.5);
          player.velocity.add(push);
          this.juice.addTrauma(0.3);
          this.juice.spawnSparks(
            new THREE.Vector3(player.position.x, player.position.y + 0.9, player.position.z),
            new THREE.Vector3(0, 1, 0), 12, 0xff3b2a, 7
          );
        }
        this.audio.enemyShot();
      }
      this._move(dt, dir, 1.2);
      return;
    }

    if (this.lunge > 0) this.lunge -= dt;
    if (this.lungeCd <= 0 && dist > 3 && dist < 8) {
      this.lunge = 0.26;
      this.lungeCd = 2.4;
      this.juice.spawnSparks(this.position.clone().setY(this.position.y + 0.4), new THREE.Vector3(0, 0.3, 0), 6, this.def.visor, 3);
    }

    if (dist < 2.5 && this.attackCd <= 0) {
      this.windup = 0.34;
      this.attackCd = 1.25;
      this._move(dt, dir, 0.4);
      return;
    }

    const speed = this.def.speed + (this.lunge > 0 ? 9 : 0);
    this._move(dt, dir, dist > 1.7 || this.lunge > 0 ? speed : 0);
  }

  _updateGunner(dt, dir, dist, player, ctx) {
    this._avoidPit(dir);

    const eye = this._eye.set(this.position.x, this.position.y + 1.7, this.position.z);
    const target = this._target.set(player.position.x, player.position.y + 1.2, player.position.z);
    const aim = this._aim.copy(target).sub(eye);
    const aimLen = aim.length();
    aim.normalize();
    const block = this.level.raycastWorld(eye, aim, Math.max(0.5, aimLen - 0.6));
    const hasLos = !block;

    if (this.windup > 0) {
      this.windup -= dt;
      if (this.cannonArm) this.cannonArm.rotation.x = -0.25;
      if (this.windup <= 0 && hasLos && dist < 26) {
        const muzzle = new THREE.Vector3(
          this.position.x + Math.sin(this.group.rotation.y) * 0.7,
          this.position.y + 1.5,
          this.position.z + Math.cos(this.group.rotation.y) * 0.7
        );
        const spread = new THREE.Vector3(
          (Math.random() - 0.5) * 0.06,
          (Math.random() - 0.5) * 0.04,
          (Math.random() - 0.5) * 0.06
        );
        const shootDir = aim.clone().add(spread).normalize();
        ctx.projectiles.spawn({
          pos: muzzle, dir: shootDir, speed: 18, damage: 12,
          radius: 0.26, color: 0xff7a3d, owner: 'enemy', life: 4,
        });
        this.juice.flash(muzzle, 0xff7a3d, 22, 0.1);
        this.juice.spawnSparks(muzzle, shootDir.clone().negate(), 8, 0xff7a3d, 6);
        this.audio.enemyShot();
      }
      if (this.cannonArm) this.cannonArm.rotation.x *= 1 - Math.min(1, dt * 6);
      this._move(dt, dir, 0.8);
      return;
    }

    if (this.attackCd <= 0 && dist < 26 && hasLos) {
      this.windup = 0.5;
      this.attackCd = Math.max(1.15, 2.3 - this.maxHp * 0.002);
      return;
    }

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = 1.4 + Math.random() * 1.8;
      this.strafeDir *= -1;
    }

    const move = this._muzzle;
    move.set(0, 0, 0);
    if (dist > 13) {
      move.copy(dir);
    } else if (dist < 7.5) {
      move.copy(dir).multiplyScalar(-1);
    } else {
      move.set(-dir.z, 0, dir.x).multiplyScalar(this.strafeDir);
    }
    move.x += dir.x * 0.15;
    move.z += dir.z * 0.15;
    move.normalize();
    this._move(dt, move, this.def.speed);
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.isMesh) {
        // Геометрии общие — удаляем только материалы
      }
    });
    this.matBody.dispose();
    this.matTrim.dispose();
    this.matVisor.dispose();
    this.matGlow.dispose();
  }
}

export class EnemyManager {
  constructor({ scene, level, juice, audio, player, projectiles }) {
    this.scene = scene;
    this.level = level;
    this.juice = juice;
    this.audio = audio;
    this.player = player;
    this.projectiles = projectiles;

    this.list = [];
    this.pending = [];
    this.wave = 1;
    this.waveActive = false;
    this.kills = 0;
    this.onKill = null;
    this.onWaveClear = null;
    this._dead = [];
    this.spawnCap = 14;
    this.damageMul = 1;
    this.lifesteal = 0;

    this.teleportGeo = new THREE.CylinderGeometry(0.9, 0.9, 7, 12, 1, true);
    this.teleports = [];
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffa53c, transparent: true, opacity: 0,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.teleportGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.teleports.push({ mesh, mat, busy: false });
    }
    this._tmp = new THREE.Vector3();
  }

  reset() {
    for (const e of this.list) e.dispose();
    this.list.length = 0;
    this.pending.length = 0;
    for (const t of this.teleports) {
      t.busy = false;
      t.mesh.visible = false;
      t.mat.opacity = 0;
    }
    this.wave = 1;
    this.waveActive = false;
    this.kills = 0;
    this.damageMul = 1;
    this.lifesteal = 0;
    this._dead.length = 0;
  }

  _takeTeleport() {
    for (const t of this.teleports) {
      if (!t.busy) return t;
    }
    return this.teleports[0];
  }

  _pickSpawn() {
    const pts = this.level.spawnPoints;
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < 8; i++) {
      const p = pts[(Math.random() * pts.length) | 0];
      const d = Math.hypot(p[0] - this.player.position.x, p[2] - this.player.position.z);
      if (d < 8) continue;
      const score = d + Math.random() * 6;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (!best) best = pts[(Math.random() * pts.length) | 0];
    return new THREE.Vector3(best[0], 0, best[2]);
  }

  startWave(n) {
    this.wave = n;
    this.waveActive = true;
    this.pending.length = 0;

    const count = Math.min(18, 3 + n * 2);
    const gunners = Math.min(7, 1 + Math.floor(n / 2));
    for (let i = 0; i < count; i++) {
      const type = i < gunners ? 'gunner' : 'rusher';
      const pos = this._pickSpawn();
      const tele = this._takeTeleport();
      tele.busy = true;
      tele.mesh.visible = true;
      tele.mesh.position.set(pos.x, 3.5, pos.z);
      tele.mat.color.setHex(type === 'gunner' ? 0xffa53c : 0xff3b2a);
      tele.mat.opacity = 0;
      tele.mesh.scale.set(1, 1, 1);
      this.pending.push({
        pos, type, timer: 0.55 + i * 0.32, total: 0.55 + i * 0.32, tele,
      });
    }
    this.audio.wave();
  }

  get aliveCount() {
    let n = 0;
    for (const e of this.list) if (e.alive) n++;
    return n;
  }

  get remaining() {
    return this.aliveCount + this.pending.length;
  }

  update(dt) {
    // Телепорт-спавн
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.timer -= dt;
      const progress = 1 - Math.max(0, p.timer) / p.total;
      if (p.tele) {
        p.tele.mat.opacity = Math.sin(Math.min(1, progress) * Math.PI) * 0.85;
        const s = 1.6 - progress * 0.7;
        p.tele.mesh.scale.set(s, 1, s);
      }
      if (p.timer <= 0) {
        if (this.aliveCount < this.spawnCap) {
          const enemy = new Enemy({
            type: p.type, scene: this.scene, level: this.level,
            juice: this.juice, audio: this.audio,
            position: p.pos, wave: this.wave,
          });
          this.list.push(enemy);
          this.juice.spawnDebris(p.pos.clone().setY(1), 16, [0x9ff4ff, 0xffffff], 5);
          this.juice.flash(p.pos.clone().setY(1.2), 0xffa53c, 22, 0.15);
        } else {
          p.timer = 0.5;
          continue;
        }
        if (p.tele) {
          p.tele.busy = false;
          p.tele.mesh.visible = false;
          p.tele.mat.opacity = 0;
        }
        this.pending.splice(i, 1);
      }
    }

    // Враги
    for (const e of this.list) {
      if (!e.alive) continue;
      e.update(dt, {
        player: this.player,
        projectiles: this.projectiles,
        enemies: this.list,
      });
    }

    // Расталкивание
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.list.length; j++) {
        const b = this.list[j];
        if (!b.alive) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const d2 = dx * dx + dz * dz;
        const min = (a.radius + b.radius) * 0.95;
        if (d2 > 0.0001 && d2 < min * min) {
          const d = Math.sqrt(d2);
          const push = (min - d) / d * 0.5;
          a.position.x -= dx * push;
          a.position.z -= dz * push;
          b.position.x += dx * push;
          b.position.z += dz * push;
          a.group.position.copy(a.position);
          b.group.position.copy(b.position);
        }
      }
    }

    // Удаление мёртвых
    if (this._dead.length) {
      for (const e of this._dead) {
        const idx = this.list.indexOf(e);
        if (idx >= 0) this.list.splice(idx, 1);
        e.dispose();
      }
      this._dead.length = 0;
    }

    if (this.waveActive && this.pending.length === 0 && this.aliveCount === 0) {
      this.waveActive = false;
      if (this.onWaveClear) this.onWaveClear(this.wave);
    }
  }

  raycast(origin, dir, maxDist) {
    let best = null;
    for (const e of this.list) {
      if (!e.alive) continue;
      const bodyY = e.position.y + e.height * 0.55;
      let t = raySphere(origin, dir, e.position.x, bodyY, e.position.z, e.radius * 1.06);
      if (t !== null && t < maxDist && (!best || t < best.dist)) {
        best = { enemy: e, dist: t, head: false };
      }
      const headY = e.position.y + e.height - 0.18;
      t = raySphere(origin, dir, e.position.x, headY, e.position.z, 0.3);
      if (t !== null && t < maxDist && (!best || t < best.dist)) {
        best = { enemy: e, dist: t, head: true };
      }
    }
    return best;
  }

  applyDamage(enemy, amount, point, dir, opts = {}) {
    if (!enemy || !enemy.alive) return;
    const dealt = amount * this.damageMul;
    const killed = enemy.damage(dealt, point, dir, opts);
    if (this.lifesteal > 0) this.player.heal(dealt * this.lifesteal);
    if (killed) {
      this.kills++;
      this._dead.push(enemy);
      if (this.onKill) this.onKill(enemy);
    }
  }

  clearAll() {
    for (const e of this.list) e.dispose();
    this.list.length = 0;
    this.pending.length = 0;
    for (const t of this.teleports) {
      t.busy = false;
      t.mesh.visible = false;
      t.mat.opacity = 0;
    }
    this._dead.length = 0;
  }
}
