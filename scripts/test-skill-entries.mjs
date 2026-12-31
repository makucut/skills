import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const name of ['creator', 'director', 'local-worker']) {
  const url = new URL(`../skills/makucut-${name}/SKILL.md`, import.meta.url);
  const entry = readFileSync(url, 'utf8');
  const core = {
    creator: ['get-work', 'apply-preset', 'prepare-frames', 'check-frames', 'upload-shot', '回读'],
    director: ['自写', '单镜例外', 'Handoff', 'approved content'],
    'local-worker': ['doctor', 'inventory', 'run --once', 'status', '回执'],
  };
  for (const term of core[name]) assert.ok(entry.includes(term), name + ' missing local guidance: ' + term);
  assert.doesNotMatch(entry, /```|^export |^npm install /m);
  assert.match(entry, /https:\/\/makucut\.com\/zh\/guide/);
  assert.match(entry, /https:\/\/makucut\.com\/guide/);
  for (const [, target] of entry.matchAll(/\]\(([^)]+)\)/g)) {
    if (target.startsWith('https://')) continue;
    const [file, anchor] = target.split('#');
    const doc = readFileSync(new URL(file, url), 'utf8');
    if (anchor) {
      const headings = [...doc.matchAll(/^#+ (.*)$/gm)].map(m => m[1].toLowerCase().replaceAll(' ', '-'));
      assert.ok(headings.includes(anchor), name + ' missing ' + target);
    }
  }
}
