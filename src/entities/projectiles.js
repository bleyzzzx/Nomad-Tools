import * as THREE from 'three';

function segmentPointDist2(ax, ay, az, bx, by, bz, px, py, pz) {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const ab2 = abx * abx + aby * aby + abz * abz;
  let t = ab2 > 0 ? (apx * abx + apy * aby + apz * abz) / ab2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = ax + abx * t - px;
  const dy = ay + aby * t - py;
  const dz = az + abz * t - pz;
  return dx * dx + dy * dy + dz * dz;
}

// Пул снарядов: общая геометрия, переиспользуемые меши и динамические источники света.
export class ProjectilePool {
  constructor(scene, level, juice, max = 48) {
    this.scene = scene;
    this.level = level;
    this.juice = juice;
    this.max = max;
    this.items = [];
    this.cursor = 0;
    this.time = 0;

    this.geo = new THREE.SphereGeometry(1, 10, 8);
    this.lightPool = [];
    for (let i = 0; i < 6; i++) {
      const light = new THREE.PointLight(0xffa53c, 0, 12, 2);
      light.visible = false;
      scene.add(light);
      this.lightPool.push({ light, busy: false });
    }

    for (let i = 0; i < max; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffa53c, toneMapped: false });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.items.push({
        mesh, mat, alive: false,
        pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(),
        dir: new THREE.Vector3(), life: 0, damage: 0, radius: 0.22,
        owner: 'player', light: null, trail: 0, color: 0xffa53c,
      });
    }
    this._tmp = new THREE.Vector3();
  }

  _takeLight() {
    for (const l of this.lightPool) {
      if (!l.busy) {
        l.busy = true;
        l.light.visible = true;
        return l;
      }
    }
    return null;
  }

  _freeLight(l) {
    if (!l) return;
    l.busy = false;
    l.light.visible = false;
    l.light.intensity = 0;
  }

  spawn({ pos, dir, speed = 40, damage = 20, radius = 0.22, color = 0xffa53c, owner = 'player', life = 3 }) {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    const light = this._takeLight();
    p.alive = true;
    p.pos.copy(pos);
    p.prev.copy(pos);
    p.dir.copy(dir).normalize();
    p.vel.copy(p.dir).multiplyScalar(speed);
    p.life = life;
    p.damage = damage;
    p.radius = radius;
    p.owner = owner;
    p.color = color;
    p.trail = 0;
    p.mesh.visible = true;
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(radius);
    p.mat.color.setHex(color);
    if (light) {
      light.light.color.setHex(color);
      light.light.position.copy(pos);
      light.light.intensity = owner === 'player' ? 18 : 14;
      p.light = light;
    } else {
      p.light = null;
    }
    return p;
  }

  update(dt, ctx) {
    this.time += dt;
    for (const p of this.items) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this._kill(p);
        continue;
      }

      const step = p.vel.length() * dt;
      const worldHit = this.level.raycastWorld(p.pos, p.dir, step + p.radius);
      if (worldHit) {
        this.juice.impact(worldHit.point, worldHit.normal, worldHit.mesh, p.color, 8);
        this.juice.spawnDebris(worldHit.point, 6, [p.color, 0xffffff], 4);
        this._kill(p);
        continue;
      }

      p.prev.copy(p.pos);
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.light) p.light.light.position.copy(p.pos);

      // След
      p.trail += dt;
      if (p.trail > 0.035) {
        p.trail = 0;
        this.juice.particles.spawn({
          pos: p.pos,
          vel: this._tmp.set((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6),
          color: p.color,
          size: p.radius * 0.55,
          life: 0.22,
          gravity: 0,
        });
      }

      if (p.owner === 'player') {
        const list = ctx.enemies || [];
        for (const e of list) {
          if (!e.alive) continue;
          const cy = e.position.y + e.centerHeight;
          const d2 = segmentPointDist2(
            p.prev.x, p.prev.y, p.prev.z,
            p.pos.x, p.pos.y, p.pos.z,
            e.position.x, cy, e.position.z
          );
          const reach = p.radius + e.radius + 0.12;
          if (d2 < reach * reach) {
            const hitPoint = p.pos.clone();
            ctx.onEnemyHit(e, p.damage, hitPoint, p.dir.clone());
            this.juice.spawnSparks(hitPoint, p.dir.clone().negate(), 12, p.color, 7);
            this._kill(p);
            break;
          }
        }
      } else if (ctx.player && ctx.player.alive) {
        const pl = ctx.player;
        const d2 = segmentPointDist2(
          p.prev.x, p.prev.y, p.prev.z,
          p.pos.x, p.pos.y, p.pos.z,
          pl.position.x, pl.position.y + 0.95, pl.position.z
        );
        const reach = p.radius + 0.5;
        if (d2 < reach * reach) {
          ctx.onPlayerHit(p.damage, p.pos.clone());
          this.juice.spawnSparks(p.pos.clone(), p.dir.clone().negate(), 14, p.color, 8);
          this._kill(p);
        }
      }
    }
  }

  deflect(origin, radius, newDir, damageBoost = 1.6) {
    let count = 0;
    for (const p of this.items) {
      if (!p.alive || p.owner !== 'enemy') continue;
      if (p.pos.distanceTo(origin) > radius) continue;
      p.owner = 'player';
      p.dir.copy(newDir).normalize();
      p.vel.copy(p.dir).multiplyScalar(52);
      p.damage *= damageBoost;
      p.color = 0x9ff4ff;
      p.mat.color.setHex(0x9ff4ff);
      if (p.light) p.light.light.color.setHex(0x9ff4ff);
      p.life = Math.max(p.life, 2);
      count++;
    }
    return count;
  }

  _kill(p) {
    p.alive = false;
    p.mesh.visible = false;
    this._freeLight(p.light);
    p.light = null;
  }

  clear() {
    for (const p of this.items) {
      if (p.alive) this._kill(p);
    }
  }
}
