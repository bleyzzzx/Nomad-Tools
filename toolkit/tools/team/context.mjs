// Сбор контекста проекта для команды: дерево файлов + исходники в бюджете символов.
import fs from 'node:fs/promises';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.tmp', '.mlai', 'team', 'skills', 'toolkit', 'coverage']);
const INCLUDE_EXT = new Set(['.js', '.mjs', '.html', '.css', '.json', '.glsl', '.md']);

async function walk(dir, root, out, depth = 0) {
  if (depth > 5) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(full, root, out, depth + 1);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.glb') || entry.name.endsWith('.png') || entry.name.endsWith('.lock')) {
        out.push({ rel, binary: true, size: (await fs.stat(full)).size });
        continue;
      }
      out.push({ rel, binary: false, size: (await fs.stat(full)).size });
    }
  }
}

export async function collectTree(root) {
  const out = [];
  await walk(root, root, out);
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

function importance(rel) {
  if (rel === 'index.html') return 0;
  if (rel === 'package.json') return 1;
  if (/^src\/main\.js$/.test(rel)) return 2;
  if (/^src\/core\//.test(rel)) return 3;
  if (/^src\/entities\//.test(rel)) return 4;
  if (/^src\/world\//.test(rel)) return 5;
  if (/^src\/effects\//.test(rel)) return 6;
  if (/^src\/ui\//.test(rel)) return 7;
  if (/^src\//.test(rel)) return 8;
  if (/^tools\//.test(rel)) return 9;
  return 10;
}

export async function buildContext(root, { maxTotal = 120000, maxFile = 24000, only = [] } = {}) {
  const tree = await collectTree(root);
  const lines = [];
  let total = 0;

  const treeText = tree
    .map((f) => (f.binary ? `${f.rel} (${Math.round(f.size / 1024)} КБ)` : f.rel))
    .join('\n');
  lines.push(`## Дерево проекта\n${treeText}`);
  total += treeText.length;

  const candidates = tree
    .filter((f) => !f.binary && INCLUDE_EXT.has(path.extname(f.rel)))
    .filter((f) => !/^(tools\/team|tools\/checks|toolkit)\//.test(f.rel))
    .filter((f) => (only.length ? only.some((p) => f.rel.startsWith(p)) : true))
    .sort((a, b) => importance(a.rel) - importance(b.rel) || a.rel.localeCompare(b.rel));

  const files = [];
  for (const file of candidates) {
    if (total >= maxTotal) break;
    let text;
    try {
      text = await fs.readFile(path.join(root, file.rel), 'utf8');
    } catch {
      continue;
    }
    const budget = Math.min(maxFile, maxTotal - total);
    if (budget < 400) break;
    const clipped = text.length > budget ? `${text.slice(0, budget)}\n… [обрезано, всего ${text.length} символов]` : text;
    const block = `## Файл: ${file.rel}\n\`\`\`\n${clipped}\n\`\`\``;
    files.push(file.rel);
    lines.push(block);
    total += block.length;
  }

  return { text: lines.join('\n\n'), files, chars: total };
}
