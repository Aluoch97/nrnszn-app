// Builds src/edge/sops-data.js from the files in sops/ (Dec 6, 2026). The team SOPs are NOT public files: they are bundled into
// the server code and /api/team hands them only to signed-in team members. `npm run build` and `npm run check` run this first;
// tests/team.unit.mjs fails if the committed file is out of date.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { splitFront } from '../src/lib/sopmd.js';

export function buildSops(dir = 'sops') {
  const list = readdirSync(dir).filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md').sort().map((f) => {
    const { meta, body } = splitFront(readFileSync(`${dir}/${f}`, 'utf8'));
    const slug = f.replace(/\.md$/, '');
    if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw new Error(`SOP file name must be lowercase-with-dashes: ${f}`);
    if (!meta.title || !meta.summary || !/^\d{4}-\d{2}-\d{2}$/.test(meta.updated || '')) throw new Error(`SOP ${f} needs title, summary and updated (YYYY-MM-DD)`);
    return { slug, title: meta.title, summary: meta.summary, updated: meta.updated, order: Number(meta.order) || 99, body: body.trim() };
  });
  list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  return `// Made by scripts/gen-sops.mjs from sops/*.md. Do not edit by hand: change the .md file and run the build.\nexport const SOPS = ${JSON.stringify(list, null, 1)};\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync('src/edge/sops-data.js', buildSops());
  console.log('sops: src/edge/sops-data.js written');
}
