import * as THREE from 'three';

// Процедурные PBR-текстуры: всё рисуется на offscreen-canvas, ни одного файла.

let anisotropy = 4;
const cache = new Map();
const base = {};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(canvas, { srgb = false, repeat = 1, mag = THREE.LinearFilter } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  tex.magFilter = mag;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function addGrain(ctx, size, amount, rng) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function panels(ctx, size, rng, cells, lineColor, lightColor) {
  const step = size / cells;
  ctx.lineWidth = 3;
  for (let i = 0; i <= cells; i++) {
    const p = Math.round(i * step) + 0.5;
    ctx.strokeStyle = lineColor;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
    ctx.strokeStyle = lightColor;
    ctx.beginPath();
    ctx.moveTo(p + 3, 0);
    ctx.lineTo(p + 3, size);
    ctx.moveTo(0, p + 3);
    ctx.lineTo(size, p + 3);
    ctx.stroke();
  }
}

function rivets(ctx, size, rng, cells, color) {
  const step = size / cells;
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      if (rng() > 0.7) continue;
      const x = i * step + 14 + rng() * 8;
      const y = j * step + 14 + rng() * 8;
      const r = 3 + rng() * 2;
      const g = ctx.createRadialGradient(x - 1, y - 1, 0, x, y, r * 2);
      g.addColorStop(0, color);
      g.addColorStop(0.5, 'rgba(0,0,0,0.45)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function scratches(ctx, size, rng, count, color) {
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 8 + rng() * 70;
    const a = rng() * Math.PI * 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.6 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
}

function grime(ctx, size, rng, count, alpha) {
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 10 + rng() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${alpha})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ------------------------------------------------------------- каменная кладка
function buildMasonry(seed, palette, rows = 6) {
  const size = 512;
  const rng = mulberry32(seed);
  const color = makeCanvas(size);
  const rough = makeCanvas(size);
  const bump = makeCanvas(size);
  const cc = color.getContext('2d');
  const rc = rough.getContext('2d');
  const bc = bump.getContext('2d');

  cc.fillStyle = palette.mortar;
  cc.fillRect(0, 0, size, size);

  const rowH = size / rows;
  const blocks = [];
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2 === 0 ? 0 : 0.5) * rowH;
    let x = -offset;
    while (x < size) {
      const w = rowH * (1.1 + rng() * 1.4);
      const shade = palette.tints[(rng() * palette.tints.length) | 0];
      const y = r * rowH;
      const pad = 2.5 + rng() * 2;
      cc.fillStyle = shade;
      cc.fillRect(x + pad, y + pad, w - pad * 2, rowH - pad * 2);
      // Объём блока: свет сверху, тень снизу
      cc.fillStyle = 'rgba(255,255,255,0.055)';
      cc.fillRect(x + pad, y + pad, w - pad * 2, 3);
      cc.fillStyle = 'rgba(0,0,0,0.35)';
      cc.fillRect(x + pad, y + rowH - pad - 3, w - pad * 2, 3);
      blocks.push({ x, y, w, h: rowH });
      x += w;
    }
  }

  // Пятна копоти, мха и потеков
  for (let i = 0; i < 90; i++) {
    const bx = blocks[(rng() * blocks.length) | 0];
    const cx = bx.x + rng() * bx.w;
    const cy = bx.y + rng() * bx.h;
    const r = 6 + rng() * 42;
    const g = cc.createRadialGradient(cx, cy, 0, cx, cy, r);
    const pick = rng();
    if (pick > 0.78) g.addColorStop(0, 'rgba(58,74,44,0.35)');
    else if (pick > 0.5) g.addColorStop(0, 'rgba(0,0,0,0.42)');
    else g.addColorStop(0, 'rgba(120,110,96,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = g;
    cc.beginPath();
    cc.arc(cx, cy, r, 0, Math.PI * 2);
    cc.fill();
  }

  // Трещины по кладке
  cc.strokeStyle = 'rgba(10,9,8,0.7)';
  for (let i = 0; i < 10; i++) {
    let x = rng() * size;
    let y = rng() * size;
    cc.lineWidth = 0.8 + rng() * 1.6;
    cc.beginPath();
    cc.moveTo(x, y);
    const steps = 4 + ((rng() * 6) | 0);
    for (let s = 0; s < steps; s++) {
      x += (rng() - 0.5) * 60;
      y += (rng() - 0.5) * 60;
      cc.lineTo(x, y);
    }
    cc.stroke();
  }
  scratches(cc, size, rng, 50, 'rgba(200,190,170,0.05)');
  addGrain(cc, size, 30, rng);

  rc.fillStyle = '#d6d6d6';
  rc.fillRect(0, 0, size, size);
  for (const b of blocks) {
    rc.fillStyle = `rgba(180,180,180,${0.1 + rng() * 0.35})`;
    rc.fillRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8);
  }
  addGrain(rc, size, 34, rng);

  bc.fillStyle = '#5a5a5a';
  bc.fillRect(0, 0, size, size);
  for (const b of blocks) {
    bc.fillStyle = `rgb(${150 + rng() * 60},${150 + rng() * 60},${150 + rng() * 60})`;
    bc.fillRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8);
  }
  addGrain(bc, size, 26, rng);

  return {
    map: toTexture(color, { srgb: true }),
    roughnessMap: toTexture(rough),
    bumpMap: toTexture(bump),
  };
}

// ------------------------------------------------------------------ металл
function buildMetal(seed, baseColor) {
  const size = 512;
  const rng = mulberry32(seed);
  const color = makeCanvas(size);
  const rough = makeCanvas(size);
  const bump = makeCanvas(size);
  const cc = color.getContext('2d');
  const rc = rough.getContext('2d');
  const bc = bump.getContext('2d');

  const grad = cc.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, baseColor[0]);
  grad.addColorStop(0.5, baseColor[1]);
  grad.addColorStop(1, baseColor[2]);
  cc.fillStyle = grad;
  cc.fillRect(0, 0, size, size);

  panels(cc, size, rng, 4, 'rgba(0,0,0,0.55)', 'rgba(255,255,255,0.07)');
  rivets(cc, size, rng, 4, 'rgba(190,200,210,0.55)');
  scratches(cc, size, rng, 70, 'rgba(210,225,235,0.10)');
  grime(cc, size, rng, 26, 0.34);
  addGrain(cc, size, 18, rng);

  rc.fillStyle = '#9c9c9c';
  rc.fillRect(0, 0, size, size);
  panels(rc, size, rng, 4, '#6a6a6a', '#c4c4c4');
  scratches(rc, size, rng, 80, 'rgba(60,60,60,0.5)');
  grime(rc, size, rng, 24, 0.18);
  addGrain(rc, size, 26, rng);

  bc.fillStyle = '#808080';
  bc.fillRect(0, 0, size, size);
  panels(bc, size, rng, 4, '#464646', '#b4b4b4');
  rivets(bc, size, rng, 4, 'rgba(235,235,235,0.9)');
  scratches(bc, size, rng, 70, 'rgba(30,30,30,0.4)');
  addGrain(bc, size, 30, rng);

  return {
    map: toTexture(color, { srgb: true }),
    roughnessMap: toTexture(rough),
    bumpMap: toTexture(bump),
  };
}

// ----------------------------------------------------------------- бетон
function buildConcrete() {
  const size = 512;
  const rng = mulberry32(4242);
  const color = makeCanvas(size);
  const rough = makeCanvas(size);
  const bump = makeCanvas(size);
  const cc = color.getContext('2d');
  const rc = rough.getContext('2d');
  const bc = bump.getContext('2d');

  cc.fillStyle = '#31363b';
  cc.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 4 + rng() * 60;
    const g = cc.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rng() > 0.5 ? 'rgba(70,78,84,0.5)' : 'rgba(20,23,26,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = g;
    cc.beginPath();
    cc.arc(x, y, r, 0, Math.PI * 2);
    cc.fill();
  }
  // Трещины
  cc.strokeStyle = 'rgba(8,10,12,0.75)';
  for (let i = 0; i < 12; i++) {
    let x = rng() * size;
    let y = rng() * size;
    cc.lineWidth = 1 + rng() * 2.2;
    cc.beginPath();
    cc.moveTo(x, y);
    const steps = 5 + Math.floor(rng() * 7);
    for (let s = 0; s < steps; s++) {
      x += (rng() - 0.5) * 70;
      y += (rng() - 0.5) * 70;
      cc.lineTo(x, y);
    }
    cc.stroke();
  }
  scratches(cc, size, rng, 40, 'rgba(200,205,210,0.06)');
  addGrain(cc, size, 34, rng);

  rc.fillStyle = '#d0d0d0';
  rc.fillRect(0, 0, size, size);
  addGrain(rc, size, 40, rng);
  bc.fillStyle = '#8a8a8a';
  bc.fillRect(0, 0, size, size);
  addGrain(bc, size, 80, rng);

  return {
    map: toTexture(color, { srgb: true }),
    roughnessMap: toTexture(rough),
    bumpMap: toTexture(bump),
  };
}

// ------------------------------------------------------------------ лава
function buildLava() {
  const size = 512;
  const rng = mulberry32(777);
  const color = makeCanvas(size);
  const emissive = makeCanvas(size);
  const rough = makeCanvas(size);
  const cc = color.getContext('2d');
  const ec = emissive.getContext('2d');
  const rc = rough.getContext('2d');

  cc.fillStyle = '#120a08';
  cc.fillRect(0, 0, size, size);
  ec.fillStyle = '#000000';
  ec.fillRect(0, 0, size, size);
  rc.fillStyle = '#c8c8c8';
  rc.fillRect(0, 0, size, size);

  const cracks = [];
  for (let i = 0; i < 8; i++) {
    let x = rng() * size;
    let y = rng() * size;
    const pts = [[x, y]];
    const branches = 8 + Math.floor(rng() * 10);
    let angle = rng() * Math.PI * 2;
    for (let s = 0; s < branches; s++) {
      angle += (rng() - 0.5) * 1.4;
      x += Math.cos(angle) * (18 + rng() * 42);
      y += Math.sin(angle) * (18 + rng() * 42);
      pts.push([x, y]);
    }
    cracks.push(pts);
  }

  function strokeCracks(ctx, width, core, glow) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const pts of cracks) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = 26;
      ctx.strokeStyle = core;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  strokeCracks(ec, 5, '#ff7a18', '#ff4a00');
  strokeCracks(ec, 2, '#ffe6a8', '#ffb347');
  strokeCracks(cc, 4, '#3d1308', '#ff5a10');
  strokeCracks(rc, 6, '#2a2a2a', '#000');

  // Пятна остывшей корки
  for (let i = 0; i < 40; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 12 + rng() * 60;
    const g = cc.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(12,8,7,0.85)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = g;
    cc.beginPath();
    cc.arc(x, y, r, 0, Math.PI * 2);
    cc.fill();
  }
  addGrain(cc, size, 22, rng);
  addGrain(ec, size, 16, rng);

  return {
    map: toTexture(color, { srgb: true }),
    emissiveMap: toTexture(emissive, { srgb: true }),
    roughnessMap: toTexture(rough),
  };
}

// --------------------------------------------------------- энергопанели
function buildEnergy() {
  const size = 256;
  const rng = mulberry32(9001);
  const color = makeCanvas(size);
  const emissive = makeCanvas(size);
  const cc = color.getContext('2d');
  const ec = emissive.getContext('2d');

  cc.fillStyle = '#0b1216';
  cc.fillRect(0, 0, size, size);
  ec.fillStyle = '#000000';
  ec.fillRect(0, 0, size, size);

  panels(cc, size, rng, 2, 'rgba(0,0,0,0.8)', 'rgba(120,220,255,0.10)');
  addGrain(cc, size, 20, rng);

  const strips = [
    [0.14, 0.14, 0.72, 0.045],
    [0.14, 0.82, 0.72, 0.045],
    [0.14, 0.14, 0.045, 0.72],
    [0.82, 0.14, 0.045, 0.72],
  ];
  for (const [x, y, w, h] of strips) {
    const px = x * size;
    const py = y * size;
    const pw = w * size;
    const ph = h * size;
    cc.fillStyle = '#1de5ff';
    cc.fillRect(px, py, pw, ph);
    ec.shadowColor = '#38e1ff';
    ec.shadowBlur = 18;
    ec.fillStyle = '#8ff4ff';
    ec.fillRect(px, py, pw, ph);
    ec.shadowBlur = 0;
  }
  // Мелкие индикаторы
  for (let i = 0; i < 12; i++) {
    const x = 0.25 + rng() * 0.5;
    const y = 0.25 + rng() * 0.5;
    cc.fillStyle = 'rgba(56,225,255,0.35)';
    cc.fillRect(x * size, y * size, 4, 4);
    ec.fillStyle = '#38e1ff';
    ec.fillRect(x * size, y * size, 4, 4);
  }

  return {
    map: toTexture(color, { srgb: true }),
    emissiveMap: toTexture(emissive, { srgb: true }),
  };
}

// ------------------------------------------------------- текстура декали
function buildDecal() {
  const size = 128;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 52);
  g.addColorStop(0, 'rgba(0,0,0,0.92)');
  g.addColorStop(0.28, 'rgba(8,8,8,0.85)');
  g.addColorStop(0.55, 'rgba(20,20,20,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(120,120,120,0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * 34;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 8, 64 + Math.sin(a) * 8);
    ctx.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    ctx.stroke();
  }
  const tex = toTexture(c, { srgb: true });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function initTextures(renderer) {
  anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  base.metal = buildMetal(1337, ['#4a423a', '#3a342d', '#25211c']);
  base.metalDark = buildMetal(2024, ['#332e29', '#26221e', '#17140f']);
  base.bronze = buildMetal(909, ['#7a5a32', '#5c4224', '#3a2917']);
  base.stone = buildMasonry(5150, {
    mortar: '#221d18',
    tints: ['#5f574c', '#6d6457', '#544c42', '#4a443b', '#75695a'],
  });
  base.stoneDark = buildMasonry(6161, {
    mortar: '#15120f',
    tints: ['#3c3833', '#463f38', '#33302b', '#2a2724', '#4d463d'],
  });
  base.concrete = buildConcrete();
  base.lava = buildLava();
  base.energy = buildEnergy();
  base.decal = buildDecal();
}

function cloneTex(tex, rx, ry) {
  const t = tex.clone();
  t.needsUpdate = true;
  t.repeat.set(rx, ry);
  t.anisotropy = anisotropy;
  return t;
}

// Единая точка создания материалов поверхностей.
export function surface(kind, {
  repeat = [1, 1],
  color = 0xffffff,
  roughness = 1,
  metalness = 0.75,
  emissive = 0x000000,
  emissiveIntensity = 1,
  bumpScale = 0.045,
} = {}) {
  const key = [kind, repeat[0], repeat[1], color, roughness, metalness, emissive, emissiveIntensity, bumpScale].join('|');
  if (cache.has(key)) return cache.get(key);

  const set = base[kind];
  const material = new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    emissive,
    emissiveIntensity,
  });
  if (set.map) {
    material.map = cloneTex(set.map, repeat[0], repeat[1]);
    material.map.colorSpace = THREE.SRGBColorSpace;
  }
  if (set.roughnessMap) material.roughnessMap = cloneTex(set.roughnessMap, repeat[0], repeat[1]);
  if (set.bumpMap) {
    material.bumpMap = cloneTex(set.bumpMap, repeat[0], repeat[1]);
    material.bumpScale = bumpScale;
  }
  if (set.emissiveMap) {
    material.emissiveMap = cloneTex(set.emissiveMap, repeat[0], repeat[1]);
    material.emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }
  material.roughness = roughness;
  cache.set(key, material);
  return material;
}

export function decalTexture() {
  return base.decal;
}

export function disposeTextures() {
  for (const set of Object.values(base)) {
    for (const tex of Object.values(set)) {
      if (tex && tex.dispose) tex.dispose();
    }
  }
  for (const mat of cache.values()) mat.dispose();
  cache.clear();
}
