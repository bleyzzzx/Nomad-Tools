import * as THREE from 'three';

const GRAVITY = 26;
const MAX_HP = 100;
const MAX_ARMOR = 100;
const SPEED = 10.4;
const ACCEL = 20;
const JUMP_VELOCITY = 8.8;
const DASH_SPEED = 34;
const DASH_TIME = 0.16;
const DASH_COOLDOWN = 1.5;

// Физика уровня DOOM: высокая скорость, мгновенный отклик, рывок с неуязвимостью.
export class Player {
  constructor(camera, level, audio) {
    this.camera = camera;
    this.level = level;
    this.audio = audio;

    this.position = new THREE.Vector3(0, 0, 16);
    this.velocity = new THREE.Vector3();
    this.radius = 0.42;
    this.height = 1.78;
    this.eyeHeight = 1.64;

    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.lookX = 0;
    this.lookY = 0;

    this.hp = MAX_HP;
    this.armor = MAX_ARMOR;
    this.alive = true;

    this.bonusHp = 0;
    this.bonusArmor = 0;
    this.speedMul = 1;
    this.dashCdMul = 1;

    this.grounded = true;
    this.iframes = 0;
    this.dashTime = 0;
    this.dashCooldown = 0;
    this.dashDir = new THREE.Vector3(0, 0, -1);

    this.bobTime = 0;
    this.bobOffset = 0;
    this.fovTarget = 92;
    this.baseFov = 92;

    this.lavaTimer = 0;
    this.hurtTimer = 0;
    this.footTimer = 0;
    this.time = 0;

    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.wish = new THREE.Vector3();

    this.onHurt = null;
    this.onDeath = null;
    this.onFootstep = null;
    this.onDash = null;

    this.camera.rotation.order = 'YXZ';
    camera.fov = this.baseFov;
    camera.updateProjectionMatrix();
  }

  reset() {
    this.position.set(0, 0, 16);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.hp = MAX_HP;
    this.armor = MAX_ARMOR;
    this.alive = true;
    this.bonusHp = 0;
    this.bonusArmor = 0;
    this.speedMul = 1;
    this.dashCdMul = 1;
    this.grounded = true;
    this.iframes = 0;
    this.dashTime = 0;
    this.dashCooldown = 0;
    this.bobTime = 0;
    this.lavaTimer = 0;
    this.hurtTimer = 0;
    this.time = 0;
  }

  applyLook(dx, dy, sensitivity = 0.0022) {
    if (!this.alive) return;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const lim = Math.PI / 2 - 0.02;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    this.lookX += dx * sensitivity;
    this.lookY += dy * sensitivity;
  }

  damage(amount, source) {
    if (!this.alive || this.iframes > 0 || amount <= 0) return false;
    let rest = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, amount * 0.65);
      this.armor = Math.max(0, this.armor - absorbed);
      rest -= absorbed;
    }
    this.hp -= rest;
    this.hurtTimer = 0.35;
    if (this.onHurt) this.onHurt(amount, source);
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      if (this.onDeath) this.onDeath();
    }
    return true;
  }

  heal(amount) {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  addArmor(amount) {
    if (!this.alive) return;
    this.armor = Math.min(this.maxArmor, this.armor + amount);
  }

  update(dt, input, frozen = false) {
    if (!this.alive) return;
    this.time += dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (frozen) return;

    this.lookX *= Math.exp(-10 * dt);
    this.lookY *= Math.exp(-10 * dt);

    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    this.forward.set(-sy, 0, -cy);
    this.right.set(cy, 0, -sy);

    const mx = input.move.x;
    const my = input.move.y;
    this.wish.set(0, 0, 0);
    this.wish.addScaledVector(this.forward, my);
    this.wish.addScaledVector(this.right, mx);
    if (this.wish.lengthSq() > 1) this.wish.normalize();

    // Рывок
    if (input.consumeDash() && this.dashCooldown <= 0 && this.alive) {
      this.dashTime = DASH_TIME;
      this.dashCooldown = DASH_COOLDOWN * this.dashCdMul;
      this.iframes = Math.max(this.iframes, 0.24);
      if (this.wish.lengthSq() > 0.01) this.dashDir.copy(this.wish).normalize();
      else this.dashDir.copy(this.forward);
      this.fovTarget = this.baseFov + 12;
      if (this.onDash) this.onDash();
      if (this.audio) this.audio.dash();
    }

    if (this.dashTime > 0) {
      this.dashTime -= dt;
      this.velocity.x = this.dashDir.x * DASH_SPEED;
      this.velocity.z = this.dashDir.z * DASH_SPEED;
      if (this.dashTime <= 0) {
        this.velocity.x *= 0.35;
        this.velocity.z *= 0.35;
      }
    } else {
      const control = this.grounded ? ACCEL : ACCEL * 0.35;
      const blend = 1 - Math.exp(-control * dt);
      const topSpeed = SPEED * this.speedMul;
      const targetX = this.wish.x * topSpeed;
      const targetZ = this.wish.z * topSpeed;
      this.velocity.x += (targetX - this.velocity.x) * blend;
      this.velocity.z += (targetZ - this.velocity.z) * blend;
      if (this.wish.lengthSq() < 0.01 && this.grounded) {
        const damp = Math.exp(-16 * dt);
        this.velocity.x *= damp;
        this.velocity.z *= damp;
      }
    }

    // Прыжок
    if (input.consumeJump() && this.grounded) {
      this.velocity.y = JUMP_VELOCITY;
      this.grounded = false;
      if (this.audio) this.audio.jump();
    }

    this.velocity.y -= GRAVITY * dt;

    const prevX = this.position.x;
    const prevZ = this.position.z;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.level.resolveHorizontal(this.position, this.radius, this.position.y, this.height);

    // Если стена остановила — гасим скорость по этой оси
    if (Math.abs(this.position.x - prevX) < Math.abs(this.velocity.x * dt) * 0.4) this.velocity.x *= 0.2;
    if (Math.abs(this.position.z - prevZ) < Math.abs(this.velocity.z * dt) * 0.4) this.velocity.z *= 0.2;

    const feetBefore = this.position.y;
    this.position.y += this.velocity.y * dt;
    const floor = this.level.floorHeight(this.position.x, this.position.z, this.radius * 0.9, feetBefore + 0.02);
    if (this.velocity.y <= 0 && this.position.y <= floor) {
      this.position.y = floor;
      this.velocity.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Лава
    if (this.level.isInLava(this.position)) {
      this.lavaTimer += dt;
      if (this.lavaTimer > 0.45) {
        this.lavaTimer = 0;
        this.iframes = 0;
        this.damage(7, null);
      }
    } else {
      this.lavaTimer = 0;
    }

    // Покачивание и крен камеры
    const planarSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const speedFactor = Math.min(1, planarSpeed / (SPEED * this.speedMul));
    if (this.grounded) {
      this.bobTime += dt * (6 + speedFactor * 7);
      this.footTimer += planarSpeed * dt;
      if (this.footTimer > 2.6 && speedFactor > 0.3) {
        this.footTimer = 0;
        if (this.audio) this.audio.step();
      }
    } else {
      this.bobTime += dt * 2;
    }
    const bobTarget = Math.sin(this.bobTime * 2) * 0.032 * speedFactor;
    this.bobOffset += (bobTarget - this.bobOffset) * Math.min(1, dt * 14);
    const rollTarget = -input.move.x * 0.022 + (this.dashTime > 0 ? 0.03 : 0);
    this.roll += (rollTarget - this.roll) * Math.min(1, dt * 10);

    this.fovTarget += (this.baseFov - this.fovTarget) * Math.min(1, dt * 4);
    if (Math.abs(this.camera.fov - this.fovTarget) > 0.05) {
      this.camera.fov = this.fovTarget;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(
      this.position.x,
      this.position.y + this.eyeHeight + this.bobOffset,
      this.position.z
    );
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = this.roll;
  }

  get maxHp() { return MAX_HP + this.bonusHp; }
  get maxArmor() { return MAX_ARMOR + this.bonusArmor; }
  get dashCooldownMax() { return DASH_COOLDOWN * this.dashCdMul; }
  get eyePosition() {
    return new THREE.Vector3(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z
    );
  }
}
