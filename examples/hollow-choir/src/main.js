import * as THREE from 'three';
import { initTextures } from './effects/textures.js';
import { PostFX } from './effects/postprocessing.js';
import { Input } from './core/input.js';
import { Level } from './world/level.js';
import { Player } from './core/player.js';
import { Juice } from './effects/juice.js';
import { AudioEngine } from './audio/audio.js';
import { Weapons } from './entities/weapons.js';
import { EnemyManager } from './entities/enemies.js';
import { ProjectilePool } from './entities/projectiles.js';
import { UI } from './ui/ui.js';
import { loadModels } from './entities/models.js';
import { rollPerks } from './core/perks.js';
import { DEFAULTS, PRESETS, loadSettings, qualityFor, saveSettings } from './core/settings.js';

const FIXED = 1 / 120;

let graphics = loadSettings();

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;

initTextures(renderer);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0704);
scene.fog = new THREE.FogExp2(0x140d07, 0.02);

const camera = new THREE.PerspectiveCamera(92, window.innerWidth / window.innerHeight, 0.05, 220);
scene.add(camera);

await loadModels();

const level = new Level(scene);
const juice = new Juice(scene, camera, level);
const audio = new AudioEngine();
const ui = new UI();
const input = new Input({ onPause: () => togglePause() });
const player = new Player(camera, level, audio);
const projectiles = new ProjectilePool(scene, level, juice, 48);
const weapons = new Weapons({ camera, level, juice, audio, projectiles, player, ui });
const enemies = new EnemyManager({ scene, level, juice, audio, player, projectiles });
weapons.enemies = enemies;
const post = new PostFX(renderer, scene, camera);

const game = {
  state: 'menu',
  wave: 1,
  kills: 0,
  elapsed: 0,
  nextWave: 0,
};

let accumulator = 0;
let pauseCooldown = 0;
let lastFrame = performance.now();

ui.setTouch(input.isTouch);
ui.setMuted(false);
ui.setState('menu');
weapons.root.visible = false;

player.onHurt = () => {
  ui.damage();
  juice.addTrauma(0.34);
  audio.hurt();
};
player.onDeath = () => gameOver();
player.onDash = () => juice.addTrauma(0.09);

enemies.onKill = () => {
  game.kills = enemies.kills;
  ui.setKills(enemies.kills);
  juice.addTrauma(0.05);
};

enemies.onWaveClear = () => {
  game.nextWave = 0;
  weapons.addAmmo('shells', 12);
  weapons.addAmmo('cells', 40);
  player.heal(15);
  player.addArmor(15);
  level.spawnPickups();
  openUpgrades();
};

function openUpgrades() {
  game.state = 'upgrade';
  input.enabled = false;
  input.firing = false;
  input.consumeLook();
  if (!input.isTouch) input.unlock();
  ui.setState('upgrade');
  ui.showUpgrades(rollPerks(3), game.wave, (perk) => pickPerk(perk));
  audio.pickup();
}

function pickPerk(perk) {
  if (game.state !== 'upgrade') return;
  perk.apply({ player, enemies, weapons });
  ui.setState('playing');
  ui.banner(perk.name, perk.desc, 2.4);
  audio.pickup();
  juice.flash(player.eyePosition, 0xffa53c, 26, 0.22);
  juice.addTrauma(0.12);
  game.state = 'playing';
  input.enabled = true;
  if (!input.isTouch) input.lock();
  lastFrame = performance.now();
  accumulator = 0;
  game.nextWave = 2.8;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !ui.el.settings.classList.contains('hidden')) {
    e.preventDefault();
    e.stopPropagation();
    ui.hideSettings();
    return;
  }
  if (game.state !== 'upgrade') return;
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= 3) {
    e.preventDefault();
    ui.pickUpgrade(n - 1);
  }
});

const projectileCtx = {
  enemies: enemies.list,
  player,
  onEnemyHit(enemy, damage, point, dir) {
    const headY = enemy.position.y + enemy.height - 0.18;
    const dx = point.x - enemy.position.x;
    const dy = point.y - headY;
    const dz = point.z - enemy.position.z;
    const head = dx * dx + dy * dy + dz * dz < 0.26;
    enemies.applyDamage(enemy, damage, point, dir, { knockback: 4.5, head });
    ui.hitmarker(head);
    audio.hitmarker();
    juice.addTrauma(head ? 0.12 : 0.06);
  },
  onPlayerHit(damage) {
    player.damage(damage, null);
  },
};

function onPickup(type, pos) {
  if (type === 'hp') {
    player.heal(25);
    ui.toast('+25 ЖИЗНИ');
  } else if (type === 'armor') {
    player.addArmor(30);
    ui.toast('+30 БРОНИ');
  } else if (type === 'shells') {
    weapons.addAmmo('shells', 8);
    ui.toast('+8 КАРТЕЧИ');
  } else if (type === 'cells') {
    weapons.addAmmo('cells', 30);
    ui.toast('+30 СЕРЫ');
  }
  audio.pickup();
  juice.flash(pos, 0xffa53c, 14, 0.14);
  juice.spawnSparks(pos, new THREE.Vector3(0, 1, 0), 10, 0x9ff4ff, 4);
}

function setPausedValue(paused) {
  if (paused && game.state === 'playing') {
    game.state = 'paused';
    input.enabled = false;
    input.firing = false;
    input.unlock();
    ui.setState('paused');
  } else if (!paused && game.state === 'paused') {
    game.state = 'playing';
    input.enabled = true;
    ui.setState('playing');
    if (!input.isTouch) input.lock();
    lastFrame = performance.now();
    accumulator = 0;
  }
}

function togglePause() {
  const now = performance.now();
  if (now < pauseCooldown) return;
  pauseCooldown = now + 260;
  if (game.state === 'playing') setPausedValue(true);
  else if (game.state === 'paused') setPausedValue(false);
}

document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && game.state === 'playing' && !input.isTouch) {
    pauseCooldown = performance.now() + 320;
    setPausedValue(true);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === 'playing') setPausedValue(true);
});

function beginNextWave() {
  game.wave++;
  enemies.startWave(game.wave);
  ui.banner(`ВОЛНА ${game.wave}`, `${enemies.remaining} противников`, 2.4);
  juice.addTrauma(0.1);
}

function startGame() {
  audio.init();
  game.state = 'playing';
  game.wave = 1;
  game.kills = 0;
  game.elapsed = 0;
  game.nextWave = 0;
  accumulator = 0;

  player.reset();
  weapons.reset();
  enemies.reset();
  projectiles.clear();
  juice.clear();
  level.spawnPickups();

  weapons.root.visible = true;
  input.enabled = true;
  input.firing = false;
  input.keys.clear();

  ui.setKills(0);
  ui.setHealth(player.hp, player.armor, player.maxHp, player.maxArmor);
  ui.setDash(1, true);
  ui.setState('playing');

  enemies.startWave(1);
  ui.banner('ВОЛНА 1', `${enemies.remaining} противников`, 2.4);

  if (!input.isTouch) input.lock();
  lastFrame = performance.now();
}

function gameOver() {
  if (game.state !== 'playing') return;
  game.state = 'dead';
  input.enabled = false;
  input.firing = false;
  input.unlock();
  weapons.root.visible = false;
  ui.setState('dead');
  ui.showDeathStats({
    wave: game.wave,
    kills: enemies.kills,
    time: game.elapsed,
    accuracy: weapons.accuracy,
  });
  juice.addTrauma(0.7);
  audio.enemyDeath();
}

ui.bind({
  onStart: () => startGame(),
  onResume: () => setPausedValue(false),
  onRestart: () => startGame(),
  onMute: () => {
    audio.init();
    ui.setMuted(audio.toggleMute());
  },
});

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const q = qualityFor(graphics);
  renderer.setPixelRatio(q.pixelRatio);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.setSize(w, h);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));

// Применение настроек графики: пресет, тени, свечение, яркость, гамма, FOV.
function applyGraphics(next, { persist = true } = {}) {
  graphics = next;
  const q = qualityFor(graphics);
  renderer.setPixelRatio(q.pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = !!q.shadows;
  if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
  post.applyQuality(q);
  post.setGrade(graphics);
  post.setSize(window.innerWidth, window.innerHeight);
  level.applyQuality(q);
  if (scene.fog) scene.fog.density = q.fog;
  player.baseFov = graphics.fov;
  player.fovTarget = graphics.fov;
  camera.fov = graphics.fov;
  camera.updateProjectionMatrix();
  ui.setGraphics(graphics, q);
  if (persist) saveSettings(graphics);
}

ui.bindGraphics({
  onChange: (patch) => applyGraphics({ ...graphics, ...patch }),
  onPreset: (preset) => {
    if (!PRESETS[preset]) return;
    applyGraphics({ ...graphics, preset });
  },
  onReset: () => applyGraphics({ ...DEFAULTS }),
});

applyGraphics(graphics, { persist: false });
resize();

function menuCamera(now) {
  const t = now * 0.00013;
  camera.position.set(Math.cos(t) * 23, 8.5 + Math.sin(t * 2.2) * 1.6, Math.sin(t) * 23);
  camera.lookAt(0, 2.4, 0);
  camera.rotation.z = Math.sin(t * 3.1) * 0.02;
}

function animate(now) {
  requestAnimationFrame(animate);
  const raw = Math.min(0.05, Math.max(0.0001, (now - lastFrame) / 1000));
  lastFrame = now;

  if (game.state === 'menu') {
    menuCamera(now);
    level.update(raw * 0.6);
    juice.update(raw * 0.6);
    post.render(raw);
    ui.update(raw);
    return;
  }

  const frozen = juice.hitstopTime > 0;
  const worldDt = frozen ? raw * 0.12 : raw;

  if (game.state === 'playing') {
    game.elapsed += raw;
    input.update();
    const look = input.consumeLook();
    player.applyLook(look.x, look.y, input.sensitivity);

    accumulator += worldDt;
    let steps = 0;
    while (accumulator >= FIXED && steps < 6) {
      player.update(FIXED, input);
      accumulator -= FIXED;
      steps++;
    }
    if (steps >= 6) accumulator = 0;

    weapons.update(worldDt, input, true);
    enemies.update(worldDt);
    level.updatePickups(worldDt, player, onPickup);
    projectiles.update(worldDt, projectileCtx);

    if (game.nextWave > 0) {
      game.nextWave -= raw;
      if (game.nextWave <= 0) {
        game.nextWave = 0;
        beginNextWave();
      }
    }

    const planar = Math.hypot(player.velocity.x, player.velocity.z);
    ui.setCrosshair(4 + Math.min(9, planar * 0.5) + weapons.recoil * 8);
    ui.setHealth(player.hp, player.armor, player.maxHp, player.maxArmor);
    ui.setDash(1 - player.dashCooldown / player.dashCooldownMax, player.dashCooldown <= 0);
    ui.setWave(game.wave, enemies.remaining);
    ui.setKills(enemies.kills);
  } else if (game.state === 'dead' && player.alive === false) {
    // Камера плавно опускается
    player.position.y += (0.35 - player.position.y) * Math.min(1, raw * 2.5);
    player.iframes = Math.max(player.iframes, 0);
    camera.position.set(player.position.x, player.position.y + player.eyeHeight, player.position.z);
    camera.rotation.z += (0.6 - camera.rotation.z) * Math.min(1, raw * 2);
    camera.rotation.x += (-0.35 - camera.rotation.x) * Math.min(1, raw * 2);
    enemies.update(worldDt);
    projectiles.update(worldDt, projectileCtx);
  } else if (game.state === 'paused' || game.state === 'upgrade') {
    input.consumeLook();
    enemies.update(worldDt * 0.2);
  }

  level.update(raw);
  juice.update(raw);
  if (game.state === 'playing') juice.applyShake(camera);
  post.render(raw);
  ui.update(raw);
}

requestAnimationFrame(animate);
