import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { decalTexture } from './textures.js';

const PARTICLE_COUNT = 700;
const DECAL_COUNT = 40;
const CASING_COUNT = 30;
const TRACER_COUNT = 24;
const LIGHT_COUNT = 6;

// Пул частиц: один InstancedMesh, нулевое количество аллокаций в кадре.
class Particles {
  constructor(scene) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, PARTICLE_COUNT);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    scene.add(this.mesh);

    this.items = new Array(PARTICLE_COUNT);
    this.dummy = new THREE.Object3D();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.cursor = 0;
    this.color = new THREE.Color();

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.items[i] = {
        alive: false, life: 0, maxLife: 1,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        size: 0.05, gravity: 9, drag: 0, bounce: false,
      };
      this.mesh.setMatrixAt(i, this.zero);
      this.mesh.setColorAt(i, this.color.setHex(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  spawn({ pos, vel, color = 0xffffff, size = 0.05, life = 0.5, gravity = 9, drag = 0, bounce = false }) {
    const idx = this.cursor;
    const item = this.items[idx];
    this.cursor = (this.cursor + 1) % PARTICLE_COUNT;
    item.alive = true;
    item.life = life;
    item.maxLife = life;
    item.size = size;
    item.gravity = gravity;
    item.drag = drag;
    item.bounce = bounce;
    item.pos.copy(pos);
    item.vel.copy(vel);
    this.mesh.setColorAt(idx, this.color.setHex(color));
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    const dummy = this.dummy;
    let dirty = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const it = this.items[i];
      if (!it.alive) continue;
      it.life -= dt;
      if (it.life <= 0) {
        it.alive = false;
        this.mesh.setMatrixAt(i, this.zero);
        dirty = true;
        continue;
      }
      it.vel.y -= it.gravity * dt;
      if (it.drag > 0) {
        const d = Math.exp(-it.drag * dt);
        it.vel.x *= d;
        it.vel.z *= d;
      }
      it.pos.addScaledVector(it.vel, dt);
      if (it.bounce && it.pos.y < 0.03) {
        it.pos.y = 0.03;
        it.vel.y *= -0.38;
        it.vel.x *= 0.7;
        it.vel.z *= 0.7;
      }
      const ratio = it.life / it.maxLife;
      const scale = it.size * (0.35 + 0.65 * ratio);
      dummy.position.copy(it.pos);
      dummy.rotation.set(it.pos.x * 3, it.pos.y * 3, it.pos.z * 3);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Juice {
  constructor(scene, camera, level) {
    this.scene = scene;
    this.camera = camera;
    this.level = level;

    this.particles = new Particles(scene);
    this.trauma = 0;
    this.hitstopTime = 0;
    this.time = 0;

    this._initDecals();
    this._initCasings();
    this._initTracers();
    this._initLights();
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
    this._tmpE = new THREE.Euler();
  }

  _initDecals() {
    this.decalMat = new THREE.MeshBasicMaterial({
      map: decalTexture(),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      toneMapped: false,
    });
    this.decals = [];
    this.decalCursor = 0;
    this.decalOrientation = new THREE.Euler();
  }

  _initCasings() {
    const geo = new THREE.CylinderGeometry(0.028, 0.028, 0.09, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9a24b, metalness: 0.9, roughness: 0.28 });
    this.casingMeshAsset = { geo, mat };
    this.casings = [];
    for (let i = 0; i < CASING_COUNT; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.casings.push({
        mesh, alive: false, life: 0,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        rot: new THREE.Vector3(), spin: new THREE.Vector3(),
      });
    }
    this.casingCursor = 0;
  }

  _initTracers() {
    this.tracers = [];
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < TRACER_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x9ff4ff, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.tracers.push({ mesh, mat, life: 0, maxLife: 0.07 });
    }
    this.tracerCursor = 0;
  }

  _initLights() {
    this.lights = [];
    for (let i = 0; i < LIGHT_COUNT; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 16, 2);
      light.visible = false;
      this.scene.add(light);
      this.lights.push({ light, life: 0, maxLife: 1, power: 0 });
    }
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  hitstop(seconds) {
    if (seconds > this.hitstopTime) this.hitstopTime = seconds;
  }

  flash(pos, color = 0xffb347, power = 26, life = 0.09) {
    let pick = null;
    for (const l of this.lights) {
      if (l.life <= 0) { pick = l; break; }
    }
    if (!pick) pick = this.lights[0];
    pick.light.visible = true;
    pick.light.position.copy(pos);
    pick.light.color.setHex(color);
    pick.light.intensity = power;
    pick.life = life;
    pick.maxLife = life;
    pick.power = power;
  }

  spawnSparks(point, normal, count = 10, color = 0xffb060, speed = 7) {
    const n = normal || this._tmpA.set(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const v = this._tmpB.set(
        n.x + (Math.random() - 0.5) * 1.6,
        n.y + (Math.random() - 0.5) * 1.6,
        n.z + (Math.random() - 0.5) * 1.6
      ).normalize().multiplyScalar(speed * (0.35 + Math.random() * 0.9));
      this.particles.spawn({
        pos: point,
        vel: v,
        color,
        size: 0.025 + Math.random() * 0.045,
        life: 0.25 + Math.random() * 0.4,
        gravity: 14,
        bounce: true,
      });
    }
  }

  spawnDebris(point, count = 18, colors = [0xff6a1a, 0xffd08a], speed = 6) {
    for (let i = 0; i < count; i++) {
      const v = this._tmpB.set(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.4,
        (Math.random() - 0.5) * 2
      ).normalize().multiplyScalar(speed * (0.3 + Math.random()));
      this.particles.spawn({
        pos: point,
        vel: v,
        color: colors[(Math.random() * colors.length) | 0],
        size: 0.05 + Math.random() * 0.09,
        life: 0.5 + Math.random() * 0.7,
        gravity: 16,
        bounce: true,
      });
    }
  }

  spawnSmoke(point, count = 6, color = 0x33404a) {
    for (let i = 0; i < count; i++) {
      const v = this._tmpB.set(
        (Math.random() - 0.5) * 1.2,
        0.6 + Math.random() * 1.4,
        (Math.random() - 0.5) * 1.2
      );
      this.particles.spawn({
        pos: point,
        vel: v,
        color,
        size: 0.08 + Math.random() * 0.1,
        life: 0.5 + Math.random() * 0.6,
        gravity: -1.5,
        drag: 1.8,
      });
    }
  }

  decal(point, normal, mesh, size = 0.45) {
    if (!mesh || !mesh.geometry) return;
    let entry = this.decals[this.decalCursor];
    if (!entry) {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), this.decalMat);
      m.visible = false;
      this.scene.add(m);
      entry = { mesh: m };
      this.decals[this.decalCursor] = entry;
    }
    this.decalCursor = (this.decalCursor + 1) % DECAL_COUNT;

    this._tmpQ.setFromUnitVectors(this._tmpA.set(0, 0, 1), normal);
    this.decalOrientation.setFromQuaternion(this._tmpQ);
    let geo = null;
    try {
      geo = new DecalGeometry(
        mesh,
        point,
        this.decalOrientation,
        this._tmpB.set(size, size, size)
      );
    } catch (e) {
      return;
    }
    if (entry.mesh.geometry) entry.mesh.geometry.dispose();
    entry.mesh.geometry = geo;
    entry.mesh.visible = true;
    entry.mesh.renderOrder = 1;
  }

  tracer(a, b, color = 0x9ff4ff, width = 0.022) {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % TRACER_COUNT;
    const len = a.distanceTo(b);
    if (len < 0.1) return;
    t.mesh.visible = true;
    t.mesh.position.copy(a).add(b).multiplyScalar(0.5);
    t.mesh.lookAt(b);
    t.mesh.scale.set(width, width, len);
    t.mat.color.setHex(color);
    t.mat.opacity = 0.85;
    t.life = t.maxLife;
  }

  casing(pos, dir) {
    const c = this.casings[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % CASING_COUNT;
    c.alive = true;
    c.life = 3.5;
    c.pos.copy(pos);
    c.vel.set(
      dir.x * 2 + (Math.random() - 0.5) * 1.4,
      1.6 + Math.random() * 1.4,
      dir.z * 2 + (Math.random() - 0.5) * 1.4
    );
    c.rot.set(0, 0, 0);
    c.spin.set(Math.random() * 14, Math.random() * 14, Math.random() * 14);
    c.mesh.visible = true;
    c.mesh.position.copy(pos);
  }

  impact(point, normal, mesh, color = 0xffb060, count = 10) {
    this.spawnSparks(point, normal, count, color, 6);
    this.spawnSmoke(point, 3);
    this.decal(point, normal, mesh, 0.32 + Math.random() * 0.22);
    this.flash(point, color, 10, 0.05);
  }

  update(dt) {
    this.time += dt;
    this.particles.update(dt);

    // Гильзы
    for (const c of this.casings) {
      if (!c.alive) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.alive = false;
        c.mesh.visible = false;
        continue;
      }
      c.vel.y -= 20 * dt;
      c.pos.addScaledVector(c.vel, dt);
      if (c.pos.y < 0.05) {
        c.pos.y = 0.05;
        c.vel.y *= -0.32;
        c.vel.x *= 0.6;
        c.vel.z *= 0.6;
        c.spin.multiplyScalar(0.5);
      }
      c.rot.addScaledVector(c.spin, dt);
      c.mesh.position.copy(c.pos);
      c.mesh.rotation.set(c.rot.x, c.rot.y, c.rot.z);
    }

    // Трассеры
    for (const t of this.tracers) {
      if (!t.mesh.visible) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.mesh.visible = false;
        continue;
      }
      t.mat.opacity = Math.max(0, t.life / t.maxLife) * 0.85;
    }

    // Вспышки света
    for (const l of this.lights) {
      if (l.life <= 0) continue;
      l.life -= dt;
      if (l.life <= 0) {
        l.light.visible = false;
        l.light.intensity = 0;
      } else {
        l.light.intensity = l.power * (l.life / l.maxLife);
      }
    }

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.hitstopTime = Math.max(0, this.hitstopTime - dt);
  }

  applyShake(camera) {
    if (this.trauma <= 0.001) return;
    const t = this.trauma * this.trauma;
    const time = this.time;
    camera.position.x += Math.sin(time * 47.3) * 0.11 * t;
    camera.position.y += Math.sin(time * 39.1 + 1.7) * 0.11 * t;
    camera.position.z += Math.sin(time * 43.7 + 0.6) * 0.05 * t;
    camera.rotation.z += Math.sin(time * 53.7 + 3.1) * 0.035 * t;
  }

  clear() {
    for (const it of this.particles.items) it.alive = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) this.particles.mesh.setMatrixAt(i, this.particles.zero);
    this.particles.mesh.instanceMatrix.needsUpdate = true;

    for (const c of this.casings) {
      c.alive = false;
      c.mesh.visible = false;
    }
    for (const t of this.tracers) t.mesh.visible = false;
    for (const l of this.lights) {
      l.life = 0;
      l.light.visible = false;
      l.light.intensity = 0;
    }
    for (const d of this.decals) {
      if (d && d.mesh) d.mesh.visible = false;
    }
    this.trauma = 0;
    this.hitstopTime = 0;
  }
}
