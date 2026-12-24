import * as THREE from 'three';
import { collect, applyMaterials } from './models.js';

const WEAPON_DEFS = [
  { name: 'КЛИНОК КАРАТЕЛЯ', short: 'КЛИНОК', ammo: null, cooldown: 0.46 },
  { name: 'ДРОБОВИК ИНКВИЗИТОРА', short: 'ДРОБОВИК', ammo: 'shells', cooldown: 0.78 },
  { name: 'АДСКАЯ ПУШКА', short: 'АД-ПУШКА', ammo: 'cells', cooldown: 0.1 },
];

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

export class Weapons {
  constructor({ camera, level, juice, audio, projectiles, player, ui }) {
    this.camera = camera;
    this.level = level;
    this.juice = juice;
    this.audio = audio;
    this.projectiles = projectiles;
    this.player = player;
    this.ui = ui;
    this.enemies = null;

    this.root = new THREE.Group();
    camera.add(this.root);

    this.handLight = new THREE.PointLight(0xffd6ae, 1.6, 3.2, 2);
    this.handLight.position.set(0.32, 0.18, 0.18);
    camera.add(this.handLight);

    this.mats = {
      metal: new THREE.MeshStandardMaterial({ color: 0x3a434b, metalness: 0.95, roughness: 0.32 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x14191d, metalness: 0.8, roughness: 0.5 }),
      grip: new THREE.MeshStandardMaterial({ color: 0x1d2226, metalness: 0.35, roughness: 0.85 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, metalness: 0.95, roughness: 0.28 }),
      energy: new THREE.MeshStandardMaterial({
        color: 0x0d2a30, emissive: 0xffa53c, emissiveIntensity: 2.6, metalness: 0.4, roughness: 0.25,
      }),
      hot: new THREE.MeshStandardMaterial({
        color: 0x2a1306, emissive: 0xff6a1a, emissiveIntensity: 2.2, metalness: 0.3, roughness: 0.4,
      }),
      blade: new THREE.MeshBasicMaterial({ color: 0x9ff4ff, toneMapped: false }),
      flash: new THREE.MeshBasicMaterial({
        color: 0xffcf8a, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }),
    };

    this.models = [this._buildBlade(), this._buildShotgun(), this._buildPlasma()];
    for (const m of this.models) {
      m.group.visible = false;
      this.root.add(m.group);
    }

    this.shells = 24;
    this.maxShells = 60;
    this.cells = 60;
    this.maxCells = 300;

    this.slot = 0;
    this.pending = -1;
    this.lower = 0;
    this.cooldown = 0;
    this.recoil = 0;
    this.swing = 0;
    this.bladeStrike = -1;
    this.pump = 0;
    this.flashT = 0;
    this.plasmaSpin = 0;
    this.heat = 0;

    this.shots = 0;
    this.hits = 0;
    this.cooldownMul = 1;

    this._dir = new THREE.Vector3();
    this._origin = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._muzzle = new THREE.Vector3();
    this._point = new THREE.Vector3();
    this._hitPoint = new THREE.Vector3();
    this._tmp = new THREE.Vector3();

    this._setModelVisible();
    this._refreshUI();
  }

  // ---------------------------------------------------------------- модели
  _modelGroup(key, partsMap, materialMap) {
    const glb = collect(key);
    if (!glb) return null;
    applyMaterials(glb.root, materialMap, this.mats.metal);
    const g = new THREE.Group();
    g.add(glb.root);
    for (const [name, mat] of Object.entries(partsMap)) {
      const mesh = glb.parts.get(name);
      if (mesh) mesh.material = mat;
    }
    return { group: g, parts: glb.parts };
  }

  _buildBlade() {
    const built = this._modelGroup('w_blade', { blade: this.mats.blade }, {
      blade: this.mats.blade,
      energy: this.mats.energy,
      metal: this.mats.metal,
      grip: this.mats.grip,
    });
    if (!built) return this._buildBladeFallback();
    const g = built.group;

    const glow = new THREE.Mesh(box(0.055, 0.11, 0.66), new THREE.MeshBasicMaterial({
      color: 0xffa53c, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    glow.position.set(0, 0.02, -0.38);
    g.add(glow);

    g.position.set(0.33, -0.3, -0.52);
    g.rotation.set(0.18, -0.16, -0.3);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.72);
    g.add(muzzle);

    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), this.mats.flash);
    flash.position.copy(muzzle.position);
    flash.visible = false;
    g.add(flash);

    return {
      group: g, muzzle, flash,
      parts: { core: built.parts.get('blade'), glow, emitter: built.parts.get('emitter'), hiltGlow: built.parts.get('hilt') },
      basePos: g.position.clone(), baseRot: g.rotation.clone(),
    };
  }

  _buildShotgun() {
    const built = this._modelGroup('w_shotgun', {}, {
      metal: this.mats.metal,
      dark: this.mats.dark,
      grip: this.mats.grip,
      hot: this.mats.hot,
    });
    if (!built) return this._buildShotgunFallback();
    const g = built.group;

    g.position.set(0.24, -0.24, -0.5);
    g.rotation.set(0, 0.05, 0);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -0.02, -0.8);
    g.add(muzzle);

    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), this.mats.flash);
    flash.position.copy(muzzle.position);
    flash.visible = false;
    g.add(flash);

    return {
      group: g, muzzle, flash,
      parts: { pump: built.parts.get('pump'), barrel: built.parts.get('barrel') },
      basePos: g.position.clone(), baseRot: g.rotation.clone(),
    };
  }

  _buildPlasma() {
    const built = this._modelGroup('w_plasma', { core: this.mats.energy }, {
      metal: this.mats.metal,
      dark: this.mats.dark,
      grip: this.mats.grip,
      hot: this.mats.hot,
      energy: this.mats.energy,
    });
    if (!built) return this._buildPlasmaFallback();
    const g = built.group;

    g.position.set(0.28, -0.22, -0.5);
    g.rotation.set(0, -0.02, 0);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -0.01, -0.66);
    g.add(muzzle);

    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({
      color: 0x9ff4ff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    flash.position.copy(muzzle.position);
    flash.visible = false;
    g.add(flash);

    const coils = [built.parts.get('coilA'), built.parts.get('coilB'), built.parts.get('coilC')].filter(Boolean);
    const vents = [built.parts.get('ventA'), built.parts.get('ventB'), built.parts.get('ventC')].filter(Boolean);

    return {
      group: g, muzzle, flash,
      parts: { core: built.parts.get('core'), coils, vents, canister: built.parts.get('canister') },
      basePos: g.position.clone(), baseRot: g.rotation.clone(),
    };
  }

  _buildBladeFallback() {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.24, 8), this.mats.grip);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.08;
    g.add(handle);

    const guard = new THREE.Mesh(box(0.16, 0.035, 0.06), this.mats.metal);
    g.add(guard);

    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 10), this.mats.energy);
    emitter.rotation.x = Math.PI / 2;
    emitter.position.z = -0.05;
    g.add(emitter);

    const core = new THREE.Mesh(box(0.018, 0.075, 0.62), this.mats.blade);
    core.position.set(0, 0.02, -0.38);
    g.add(core);

    const glow = new THREE.Mesh(box(0.055, 0.11, 0.66), new THREE.MeshBasicMaterial({
      color: 0xffa53c, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    glow.position.set(0, 0.02, -0.38);
    g.add(glow);

    const hiltGlow = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), this.mats.energy);
    hiltGlow.position.z = 0.12;
    g.add(hiltGlow);

    g.position.set(0.33, -0.3, -0.52);
    g.rotation.set(0.18, -0.16, -0.3);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.72);
    g.add(muzzle);

    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), this.mats.flash);
    flash.position.copy(muzzle.position);
    flash.visible = false;
    g.add(flash);

    return { group: g, muzzle, flash, parts: { core, glow, emitter, hiltGlow }, basePos: g.position.clone(), baseRot: g.rotation.clone() };
  }

  _buildShotgunFallback() {
    const g = new THREE.Group();

    const body = new THREE.Mesh(box(0.13, 0.14, 0.44), this.mats.metal);
    body.position.z = -0.02;
    g.add(body);

    const top = new THREE.Mesh(box(0.1, 0.05, 0.34), this.mats.dark);
    top.position.set(0, 0.085, -0.06);
    g.add(top);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.62, 10), this.mats.dark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = -0.46;
    g.add(barrel);

    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.5, 8), this.mats.metal);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -0.062, -0.4);
    g.add(tube);

    const pump = new THREE.Mesh(box(0.12, 0.11, 0.24), this.mats.grip);
    pump.position.set(0, -0.045, -0.34);
    g.add(pump);

    const stock = new THREE.Mesh(box(0.09, 0.13, 0.28), this.mats.grip);
    stock.position.set(0, -0.015, 0.29);
    stock.rotation.x = -0.06;
    g.add(stock);

    const grip = new THREE.Mesh(box(0.075, 0.17, 0.11), this.mats.grip);
    grip.position.set(0, -0.13, 0.14);
    grip.rotation.x = 0.28;
    g.add(grip);

    const sight = new THREE.Mesh(box(0.02, 0.03, 0.02), this.mats.hot);
    sight.position.set(0, 0.12, -0.4);
    g.add(sight);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 6, 12), this.mats.hot);
    ring.position.z = -0.77;
    g.add(ring);

    g.position.set(0.24, -0.24, -0.5);
    g.rotation.set(0, 0.05, 0);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -0.02, -0.8);
    g.add(muzzle);

    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), this.mats.flash);
    flash.position.copy(muzzle.position);
    flash.visible = false;
    g.add(flash);

    return { group: g, muzzle, flash, parts: { pump, barrel }, basePos: g.position.clone(), baseRot: g.rotation.clone() };
  }

  _buildPlasmaFallback() {
    const g = new THREE.Group();

    const body = new THREE.Mesh(box(0.17, 0.19, 0.5), this.mats.metal);
    g.add(body);

    const shroud = new THREE.Mesh(box(0.2, 0.1, 0.3), this.mats.dark);
    shroud.position.set(0, 0.11, -0.04);
    g.add(shroud);

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), this.mats.energy);
    core.position.set(0, 0, -0.02);
    g.add(core);

    const coils = [];
    for (let i = 0; i < 3; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 6, 14), this.mats.energy);
      coil.position.z = -0.2 - i * 0.09;
      g.add(coil);
      coils.push(coil);
    }

    for (const sx of [-0.045, 0.045]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.3, 8), this.mats.dark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(sx, -0.01, -0.5);
      g.add(barrel);
    }

    const grip = new THREE.Mesh(box(0.08, 0.18, 0.1), this.mats.grip);
    grip.position.set(0, -0.16, 0.12);
    grip.rotation.x = 0.2;
    g.add(grip);

    const vents = [];
    for (let i = 0; i < 3; i++) {
      const vent = new THREE.Mesh(box(0.02, 0.06, 0.05), this.mats.hot);
      vent.position.set(0.095, -0.02, -0.06 - i * 0.1);
      g.add(vent);
      vents.push(vent);
    }

    const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 8), this.mats.energy);
    canister.position.set(-0.11, -0.03, 0.1);
    canister.rotation.z = 0.15;
    g.add(canister);

    g.position.set(0.28, -0.22, -0.5);
    g.rotation.set(0, -0.02, 0);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -0.01, -0.66);
    g.add(muzzle);

    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({
      color: 0x9ff4ff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    flash.position.copy(muzzle.position);
    flash.visible = false;
    g.add(flash);

    return { group: g, muzzle, flash, parts: { core, coils, vents, canister }, basePos: g.position.clone(), baseRot: g.rotation.clone() };
  }

  // ------------------------------------------------------------- состояние
  _setModelVisible() {
    for (let i = 0; i < this.models.length; i++) {
      this.models[i].group.visible = i === this.slot;
    }
  }

  requestSlot(n) {
    if (n < 0 || n > 2 || this.pending >= 0) return;
    if (n === this.slot) return;
    this.pending = n;
    this.audio.pump();
  }

  reset() {
    this.shells = 24;
    this.cells = 60;
    this.slot = 0;
    this.pending = -1;
    this.lower = 0;
    this.cooldown = 0;
    this.recoil = 0;
    this.swing = 0;
    this.bladeStrike = -1;
    this.pump = 0;
    this.flashT = 0;
    this.heat = 0;
    this.shots = 0;
    this.hits = 0;
    this.cooldownMul = 1;
    this._setModelVisible();
    this._refreshUI();
  }

  addAmmo(type, amount) {
    if (type === 'shells') this.shells = Math.min(this.maxShells, this.shells + amount);
    if (type === 'cells') this.cells = Math.min(this.maxCells, this.cells + amount);
    if (type === 'all') {
      this.shells = Math.min(this.maxShells, this.shells + amount);
      this.cells = Math.min(this.maxCells, this.cells + amount);
    }
    this._refreshUI();
  }

  get accuracy() {
    if (!this.shots) return 0;
    return Math.round((this.hits / this.shots) * 100);
  }

  _refreshUI() {
    const def = WEAPON_DEFS[this.slot];
    let value = '∞';
    if (def.ammo === 'shells') value = String(this.shells);
    if (def.ammo === 'cells') value = String(this.cells);
    if (this.ui) {
      this.ui.setAmmo(def.name, value);
      this.ui.setWeaponSlot(this.slot);
    }
  }

  // ------------------------------------------------------------- стрельба
  _cameraRay(spread = 0) {
    this.camera.updateMatrixWorld();
    this.camera.getWorldPosition(this._origin);
    this.camera.getWorldDirection(this._dir);
    this.camera.getWorldQuaternion(this._quat);
    if (spread > 0) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * spread;
      this._tmp.set(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(this._quat);
      this._dir.copy(this._tmp);
    }
    return this._dir;
  }

  _muzzleWorld(model) {
    model.muzzle.getWorldPosition(this._muzzle);
    return this._muzzle;
  }

  _rayHit(origin, dir, range) {
    const worldHit = this.level.raycastWorld(origin, dir, range);
    const enemyHit = this.enemies ? this.enemies.raycast(origin, dir, worldHit ? worldHit.dist : range) : null;
    return { enemyHit, worldHit };
  }

  _fireShotgun() {
    if (this.shells <= 0) {
      this.audio.empty();
      this.ui.toast('НЕТ ПАТРОНОВ');
      this.cooldown = 0.35;
      return;
    }
    this.shells--;
    this.shots++;
    this.cooldown = WEAPON_DEFS[1].cooldown;
    this.recoil = 1;
    this.pump = 1;
    this.flashT = 0.06;
    this.audio.shotgun();
    this.juice.addTrauma(0.42);

    const model = this.models[1];
    const muzzle = this._muzzleWorld(model).clone();
    this.juice.flash(muzzle, 0xffb060, 34, 0.07);
    this.juice.spawnSparks(muzzle, this._dir.clone(), 6, 0xffcf8a, 5);

    this._cameraRay(0);
    const forward = this._dir.clone();
    const side = this._right.set(forward.z, 0, -forward.x).normalize();
    this.juice.casing(this._tmp.copy(muzzle).addScaledVector(side, 0.1), forward);

    let anyHit = false;
    let closest = 999;
    const origin = this._origin.clone();

    for (let i = 0; i < 8; i++) {
      const dir = this._cameraRay(0.075).clone();
      const { enemyHit, worldHit } = this._rayHit(origin, dir, 65);
      const end = this._point.copy(origin).addScaledVector(dir, 45);
      if (enemyHit) {
        anyHit = true;
        if (enemyHit.dist < closest) closest = enemyHit.dist;
        this._hitPoint.copy(origin).addScaledVector(dir, enemyHit.dist);
        this.enemies.applyDamage(enemyHit.enemy, 12, this._hitPoint, dir, {
          knockback: 3.2, head: enemyHit.head,
        });
        this.juice.spawnSparks(this._hitPoint, dir.clone().negate(), 7, 0xff8a3d, 6);
        end.copy(this._hitPoint);
      } else if (worldHit) {
        this.juice.impact(worldHit.point, worldHit.normal, worldHit.mesh, 0xffb060, 6);
        end.copy(worldHit.point);
      }
      this.juice.tracer(muzzle, end, 0xffd9a0, 0.018);
    }

    if (anyHit) {
      this.hits++;
      this.audio.hitmarker();
      this.ui.hitmarker(false);
      if (closest < 7) {
        this.juice.hitstop(0.032);
        this.juice.addTrauma(0.25);
      }
    }
    this._refreshUI();
    setTimeout(() => this.audio.pump(), 260);
  }

  _firePlasma() {
    if (this.cells <= 0) {
      this.audio.empty();
      this.ui.toast('НЕТ ЗАРЯДОВ');
      this.cooldown = 0.35;
      return;
    }
    this.cells--;
    this.shots++;
    this.cooldown = WEAPON_DEFS[2].cooldown;
    this.recoil = Math.min(1, this.recoil + 0.32);
    this.flashT = 0.05;
    this.audio.plasma();
    this.juice.addTrauma(0.06);

    const model = this.models[2];
    this._cameraRay(0);
    this.camera.getWorldPosition(this._origin);
    const spawnPos = this._origin.clone().addScaledVector(this._dir, 0.55);
    this.projectiles.spawn({
      pos: spawnPos,
      dir: this._dir.clone(),
      speed: 58,
      damage: 30,
      radius: 0.2,
      color: 0xffa53c,
      owner: 'player',
      life: 2.6,
    });
    const muzzle = this._muzzleWorld(model).clone();
    this.juice.flash(muzzle, 0xffa53c, 26, 0.06);
    this.juice.spawnSparks(muzzle, this._dir.clone(), 4, 0x9ff4ff, 4);
    this._refreshUI();
  }

  _fireBlade() {
    this.cooldown = WEAPON_DEFS[0].cooldown;
    this.swing = 0.34;
    this.bladeStrike = 0.09;
    this.audio.blade();
    this.juice.addTrauma(0.12);
  }

  _applyBladeDamage() {
    this.camera.updateMatrixWorld();
    this.camera.getWorldPosition(this._origin);
    this.camera.getWorldDirection(this._dir);
    const forward = this._dir.clone();
    const reach = 3.3;
    let hitAny = false;

    if (this.enemies) {
      for (const e of this.enemies.list) {
        if (!e.alive) continue;
        this._tmp.set(e.position.x - this._origin.x, (e.position.y + e.centerHeight) - this._origin.y, e.position.z - this._origin.z);
        const dist = this._tmp.length();
        if (dist > reach + e.radius) continue;
        this._tmp.normalize();
        if (this._tmp.dot(forward) < 0.34) continue;
        this.enemies.applyDamage(e, 62, e.position.clone().setY(e.position.y + e.centerHeight), forward, {
          knockback: 14, head: false, blade: true,
        });
        hitAny = true;
      }
    }

    const deflected = this.projectiles.deflect(
      this._origin.clone().addScaledVector(forward, 1.4), 3.2, forward, 1.8
    );
    if (deflected > 0) {
      this.audio.deflect();
      hitAny = true;
    }

    if (hitAny) {
      this.audio.hitmarker();
      this.ui.hitmarker(false);
      this.juice.hitstop(0.026);
      this.juice.addTrauma(0.2);
    }
  }

  // --------------------------------------------------------------- апдейт
  update(dt, input, canFire) {
    this.cooldown = Math.max(0, this.cooldown - dt * this.cooldownMul);
    this.recoil = Math.max(0, this.recoil - dt * 7.5);
    this.flashT = Math.max(0, this.flashT - dt);
    this.swing = Math.max(0, this.swing - dt);
    if (this.bladeStrike > 0) {
      this.bladeStrike -= dt;
      if (this.bladeStrike <= 0) {
        this.bladeStrike = -1;
        this._applyBladeDamage();
      }
    }
    if (this.pump > 0) this.pump = Math.max(0, this.pump - dt * 2.4);
    this.plasmaSpin += dt * (this.slot === 2 ? 9 : 2);

    const req = input.consumeWeaponRequest();
    if (req) {
      if (req.slot !== undefined) this.requestSlot(req.slot);
      else if (req.wheel) this.requestSlot((this.slot + (req.wheel > 0 ? 1 : 2)) % 3);
    }

    // Анимация смены
    if (this.pending >= 0) {
      this.lower = Math.min(1, this.lower + dt * 8);
      if (this.lower >= 1) {
        this.slot = this.pending;
        this.pending = -1;
        this._setModelVisible();
        this._refreshUI();
      }
    } else if (this.lower > 0) {
      this.lower = Math.max(0, this.lower - dt * 7);
    }

    if (canFire && input.firing && this.pending < 0 && this.lower < 0.12 && this.cooldown <= 0) {
      if (this.slot === 0) this._fireBlade();
      else if (this.slot === 1) this._fireShotgun();
      else if (this.slot === 2) this._firePlasma();
    }

    this._animateWeapons(dt);
  }

  _animateWeapons(dt) {
    const swayX = THREE.MathUtils.clamp(-this.player.lookX * 1.6, -0.05, 0.05);
    const swayY = THREE.MathUtils.clamp(this.player.lookY * 1.6, -0.045, 0.045);
    const speed = Math.hypot(this.player.velocity.x, this.player.velocity.z);
    const bob = Math.sin(this.player.bobTime * 2) * 0.012 * Math.min(1, speed / 10);
    const bobX = Math.cos(this.player.bobTime) * 0.01 * Math.min(1, speed / 10);

    this.root.position.set(swayX + bobX, swayY + bob - this.lower * 0.52, 0);
    this.root.rotation.z = swayX * 0.5;
    this.root.rotation.x = this.lower * 0.7;

    const model = this.models[this.slot];
    if (this.slot === 0) {
      const p = this.swing > 0 ? 1 - this.swing / 0.34 : 0;
      const arc = Math.sin(p * Math.PI);
      model.group.position.set(
        model.basePos.x - arc * 0.18,
        model.basePos.y + arc * 0.1 - this.recoil * 0.02,
        model.basePos.z + arc * 0.16
      );
      model.group.rotation.set(
        model.baseRot.x - arc * 0.6,
        model.baseRot.y + arc * 0.9,
        model.baseRot.z + arc * 1.35
      );
      model.parts.glow.material.opacity = 0.28 + Math.sin(this.plasmaSpin * 2) * 0.08;
    } else if (this.slot === 1) {
      model.group.position.set(
        model.basePos.x,
        model.basePos.y - this.recoil * 0.012,
        model.basePos.z + this.recoil * 0.11
      );
      model.group.rotation.set(model.baseRot.x + this.recoil * 0.34, model.baseRot.y, model.baseRot.z);
      model.parts.pump.position.z = -0.34 + Math.sin(this.pump * Math.PI) * -0.13;
    } else {
      model.group.position.set(
        model.basePos.x,
        model.basePos.y - this.recoil * 0.01,
        model.basePos.z + this.recoil * 0.09
      );
      model.group.rotation.set(model.baseRot.x + this.recoil * 0.18, model.baseRot.y, model.baseRot.z);
      for (let i = 0; i < model.parts.coils.length; i++) {
        model.parts.coils[i].rotation.z = this.plasmaSpin + i * 0.6;
        model.parts.coils[i].material.emissiveIntensity = 2.2 + Math.sin(this.plasmaSpin * 2 + i) * 0.7;
      }
      model.parts.core.scale.setScalar(1 + Math.sin(this.plasmaSpin * 3) * 0.12);
    }

    for (const m of this.models) {
      m.flash.visible = m === model && this.flashT > 0;
    }
    this.handLight.intensity = 1.2 + this.recoil * 3 + (this.slot === 2 ? 0.4 + Math.sin(this.plasmaSpin) * 0.2 : 0);
  }

  dispose() {
    this.camera.remove(this.root);
    this.camera.remove(this.handLight);
    for (const m of this.models) {
      m.group.traverse((o) => {
        if (o.isMesh) o.geometry.dispose();
      });
    }
    for (const mat of Object.values(this.mats)) mat.dispose();
  }
}
