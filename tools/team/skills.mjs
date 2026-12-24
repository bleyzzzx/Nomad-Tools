// Скиллы геймдева: локальная папка toolkit/skills, обновление из публичного репозитория.
// Скачивание привязано к коммиту (skills.lock.json) и сверяется по sha256.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLKIT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const REPO = 'gamedev-skills/awesome-gamedev-agent-skills';
const BRANCH = 'main';
const MAX_SKILL_BYTES = 256 * 1024;
const RAW = (ref) => `https://raw.githubusercontent.com/${REPO}/${ref}/`;

export const SKILLS = [
  { id: 'router', path: 'router/SKILL.md' },
  { id: 'threejs-scene', path: 'skills/web-engines/threejs-scene-setup/SKILL.md' },
  { id: 'threejs-light', path: 'skills/web-engines/threejs-materials-lighting/SKILL.md' },
  { id: 'threejs-gltf', path: 'skills/web-engines/threejs-gltf-loading/SKILL.md' },
  { id: 'game-feel', path: 'skills/disciplines/game-feel/SKILL.md' },
  { id: 'performance', path: 'skills/disciplines/performance-optimization/SKILL.md' },
  { id: 'fps-shooter', path: 'skills/genres/fps-shooter/SKILL.md' },
  { id: 'roguelike', path: 'skills/genres/roguelike/SKILL.md' },
  { id: 'game-ui-ux', path: 'skills/disciplines/game-ui-ux/SKILL.md' },
  { id: 'level-design', path: 'skills/disciplines/level-design/SKILL.md' },
  { id: 'game-ai', path: 'skills/disciplines/game-ai/SKILL.md' },
  { id: 'procedural-gen', path: 'skills/disciplines/procedural-gen/SKILL.md' },
];

const ROLE_SKILLS = {
  analyst: ['router', 'performance', 'game-feel'],
  designer: ['game-feel', 'level-design', 'game-ai', 'game-ui-ux'],
  lead: ['router', 'performance', 'game-feel'],
  reviewer: ['performance', 'game-ui-ux'],
};

const STACK_SKILLS = {
  three: {
    analyst: ['threejs-scene'],
    designer: ['threejs-light'],
    lead: ['threejs-scene'],
    reviewer: ['threejs-gltf'],
  },
};

const GENRE_SKILLS = {
  fps: ['fps-shooter'],
  roguelike: ['roguelike'],
};

export function skillsForRole(role, profile = {}) {
  const out = [];
  const add = (id) => {
    if (SKILLS.some((s) => s.id === id) && !out.includes(id)) out.push(id);
  };
  for (const id of ROLE_SKILLS[role] || []) add(id);
  for (const id of (STACK_SKILLS[profile?.stack] || {})[role] || []) add(id);
  if (role !== 'analyst') {
    for (const id of GENRE_SKILLS[profile?.genre] || []) add(id);
  }
  return out;
}

export function skillDir(root = TOOLKIT) {
  return path.join(root, 'skills');
}

export function lockPath(root = TOOLKIT) {
  return path.join(root, 'skills.lock.json');
}

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

async function readLock(root) {
  try {
    return JSON.parse(await fs.readFile(lockPath(root), 'utf8'));
  } catch {
    return null;
  }
}

async function resolveCommit(ref) {
  // Полный SHA можно использовать напрямую; короткий SHA и ветки резолвим через API.
  if (/^[0-9a-f]{40}$/i.test(ref)) return ref.toLowerCase();
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits/${encodeURIComponent(ref)}`, {
      headers: { 'user-agent': 'nomad-tools', accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.sha === 'string' ? data.sha : null;
  } catch {
    return null;
  }
}

// ref: конкретный коммит/ветка; latest: обновить до свежего main и переписать lock.
// Без ref и latest используется коммит из skills.lock.json (воспроизводимо).
// Если коммит не удалось определить (нет сети/API), синхронизация отменяется —
// fail-open только при явном --latest: скачиваем ветку без пиннинга и без перезаписи lock.
export async function syncSkills(root = TOOLKIT, { quiet = false, ref = '', latest = false } = {}) {
  const dir = skillDir(root);
  await fs.mkdir(dir, { recursive: true });
  const lock = await readLock(root);
  let commit;
  let pinned = true;
  if (ref) {
    commit = await resolveCommit(ref);
    if (!commit) {
      throw new Error(`[skills] не удалось разрешить коммит «${ref}» в ${REPO} (нет сети или GitHub API недоступен)`);
    }
  } else if (!latest && lock?.commit) {
    commit = lock.commit;
  } else {
    commit = await resolveCommit(BRANCH);
    if (!commit) {
      if (!latest) {
        throw new Error(
          `[skills] не удалось узнать коммит ${REPO} (нет сети или GitHub API недоступен); обновление отменено. ` +
            `Для явного обновления с ветки ${BRANCH} без пиннинга: --latest`,
        );
      }
      pinned = false;
      commit = BRANCH;
      if (!quiet) console.warn(`[skills] ВНИМАНИЕ: GitHub API недоступен, качаю из ветки ${BRANCH} без пиннинга и сверки sha (--latest)`);
    }
  }
  const base = RAW(commit);
  const verify = Boolean(lock?.commit && lock.commit === commit);
  const files = {};
  const done = [];
  const errors = [];
  let failed = 0;
  for (const skill of SKILLS) {
    let res;
    try {
      res = await fetch(base + skill.path, { headers: { 'user-agent': 'nomad-tools' } });
    } catch (err) {
      errors.push(`${skill.id}: нет сети (${err.message})`);
      if (!quiet) console.warn(`[skills] ${skill.id}: нет сети (${err.message}), пропущен`);
      continue;
    }
    if (!res.ok) {
      errors.push(`${skill.id}: HTTP ${res.status}`);
      if (!quiet) console.warn(`[skills] ${skill.id}: HTTP ${res.status}, пропущен`);
      continue;
    }
    const text = await res.text();
    if (text.length > MAX_SKILL_BYTES || /^\s*<(!doctype|html)/i.test(text)) {
      errors.push(`${skill.id}: ответ не похож на markdown (${text.length} символов)`);
      if (!quiet) console.warn(`[skills] ${skill.id}: ответ не похож на markdown (${text.length} символов), пропущен`);
      continue;
    }
    const hash = sha256(text);
    const expected = lock?.files?.[skill.id]?.sha256;
    if (verify) {
      if (!expected) {
        failed++;
        errors.push(`${skill.id}: нет записи в skills.lock.json`);
        if (!quiet) console.warn(`[skills] ${skill.id}: нет записи в skills.lock.json — файл не обновлён`);
        continue;
      }
      if (expected !== hash) {
        failed++;
        errors.push(`${skill.id}: sha256 не совпал с skills.lock.json`);
        if (!quiet) console.warn(`[skills] ${skill.id}: sha256 не совпал с skills.lock.json — файл не обновлён`);
        continue;
      }
    }
    const dest = path.join(dir, `${skill.id}.md`);
    let prev = null;
    try {
      prev = await fs.readFile(dest, 'utf8');
    } catch {
      // файла ещё нет
    }
    if (prev !== text) await fs.writeFile(dest, text, 'utf8');
    files[skill.id] = { path: skill.path, sha256: hash };
    done.push(skill.id);
  }
  if (done.length && commit !== BRANCH) {
    const merged = verify ? { ...(lock?.files || {}), ...files } : files;
    const canonical = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]]));
    const same = Boolean(lock && lock.repo === REPO && lock.commit === commit && canonical(lock.files) === canonical(merged));
    if (!same) {
      const next = { repo: REPO, commit, updatedAt: new Date().toISOString(), files: merged };
      await fs.writeFile(lockPath(root), JSON.stringify(next, null, 2) + '\n', 'utf8');
    }
  }
  return { done, errors, failed, commit, pinned };
}

export async function loadSkills(root, role, profile = {}) {
  const ids = skillsForRole(role, profile);
  const dir = skillDir(TOOLKIT);
  const parts = [];
  for (const id of ids) {
    try {
      const text = await fs.readFile(path.join(dir, `${id}.md`), 'utf8');
      parts.push(`### Скилл: ${id}\n${text.trim().slice(0, 3500)}`);
    } catch {
      // кэша нет — работаем без скилла
    }
  }
  return parts.join('\n\n');
}

export async function missingSkills() {
  const dir = skillDir(TOOLKIT);
  const missing = [];
  for (const skill of SKILLS) {
    try {
      await fs.access(path.join(dir, `${skill.id}.md`));
    } catch {
      missing.push(skill.id);
    }
  }
  return missing;
}
