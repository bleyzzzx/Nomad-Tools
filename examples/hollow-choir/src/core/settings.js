// Настройки графики: пресеты, яркость, гамма, насыщенность. Хранятся в localStorage.
const KEY = 'hollow-choir.graphics.v1';

export const PRESETS = {
  low: {
    label: 'НИЗКО',
    hint: 'слабое железо · 60+ FPS',
    pixelRatio: 1,
    shadows: false,
    shadowMap: 512,
    bloom: 0.35,
    bloomOn: true,
    grain: 0.04,
    vignette: 0.9,
    fog: 0.028,
    particles: 0.5,
    anisotropy: 1,
  },
  medium: {
    label: 'СРЕДНЕ',
    hint: 'баланс качества и скорости',
    pixelRatio: 1.5,
    shadows: true,
    shadowMap: 1024,
    bloom: 0.55,
    bloomOn: true,
    grain: 0.05,
    vignette: 0.85,
    fog: 0.02,
    particles: 0.8,
    anisotropy: 4,
  },
  ultra: {
    label: 'УЛЬТРА',
    hint: 'полная картинка · тени, свечение, зерно',
    pixelRatio: 2,
    shadows: true,
    shadowMap: 2048,
    bloom: 0.72,
    bloomOn: true,
    grain: 0.06,
    vignette: 0.8,
    fog: 0.016,
    particles: 1.2,
    anisotropy: 8,
  },
};

export const DEFAULTS = {
  preset: 'medium',
  brightness: 1,
  gamma: 1,
  saturation: 1.05,
  fov: 92,
};

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    saved = {};
  }
  const out = { ...DEFAULTS, ...saved };
  if (!PRESETS[out.preset]) out.preset = DEFAULTS.preset;
  out.brightness = clamp(Number(out.brightness) || 1, 0.4, 2);
  out.gamma = clamp(Number(out.gamma) || 1, 0.5, 2);
  out.saturation = clamp(Number(out.saturation) || 1, 0, 2);
  out.fov = clamp(Number(out.fov) || 92, 75, 110);
  return out;
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // приватный режим — просто не сохраняем
  }
}

export function presetOf(settings) {
  return PRESETS[settings.preset] || PRESETS.medium;
}

export function qualityFor(settings) {
  const p = presetOf(settings);
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return {
    ...p,
    pixelRatio: Math.min(p.pixelRatio, dpr),
  };
}
