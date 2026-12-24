// Скиллы геймдева: локальная папка toolkit/skills, обновление из публичного репозитория.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLKIT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const REPO = 'gamedev-skills/awesome-gamedev-agent-skills';
const BRANCH = 'main';
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/`;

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
  analyst: ['router', 'threejs-scene', 'performance', 'game-feel'],
  designer: ['game-feel', 'fps-shooter', 'roguelike', 'level-design', 'game-ai'],
  lead: ['router', 'threejs-scene', 'performance', 'game-feel', 'fps-shooter'],
  reviewer: ['performance', 'game-ui-ux', 'threejs-gltf', 'fps-shooter'],
};

export function skillDir(root = TOOLKIT) {
  return path.join(root, 'skills');
}

export async function syncSkills(root = TOOLKIT, { quiet = false } = {}) {
  const dir = skillDir(root);
  await fs.mkdir(dir, { recursive: true });
  const done = [];
  for (const skill of SKILLS) {
    const url = RAW + skill.path;
    const res = await fetch(url, { headers: { 'user-agent': 'mlai-team' } });
    if (!res.ok) {
      if (!quiet) console.warn(`[skills] ${skill.id}: HTTP ${res.status}, пропущен`);
      continue;
    }
    const text = await res.text();
    await fs.writeFile(path.join(dir, `${skill.id}.md`), text, 'utf8');
    done.push(skill.id);
  }
  return done;
}

export async function loadSkills(root, role) {
  const ids = ROLE_SKILLS[role] || [];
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
