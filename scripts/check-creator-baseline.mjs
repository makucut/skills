import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { TRANSFER_COMMANDS } from '../skills/makucut-creator/scripts/makucut-transfer.mjs';
import { WORKFLOW_COMMANDS } from '../skills/makucut-creator/scripts/makucut-workflows.mjs';

export const BASELINE = Object.freeze({
  syncCommit: '2932e22',
  previousTree: '5b2c9bc0ffb2ab3a9712bae6563c6ef536dd9c12',
  tree: '63748be08e16da1ae212b10495e9aa7c86515ced',
  fileCount: 31,
  commands: 76,
  readmeCommands: Object.freeze(['connect', 'manifest', 'whoami']),
  skillExamples: 3,
  formatExamples: 10,
  guidanceNames: 33,
});

const MIRROR = 'skills/makucut-creator';
const CLI = `${MIRROR}/scripts/makucut.mjs`;
const EXAMPLE_PATTERN = /makucut\.mjs"?[^\S\r\n]+([a-z][a-z0-9-]*)/g;

const names = (text, pattern) => new Set(Array.from(text.matchAll(pattern), m => m[1]));

function checkCommandSet(label, commands, advertised, expected) {
  assert.ok(commands.size, `${label} has no command examples`);
  for (const name of commands) {
    assert.ok(advertised.has(name), `${label} unknown command: ${name}`);
  }
  assert.equal(commands.size, expected, `${label} coverage changed`);
}

function checkVersionStatusRow(fileLabel, text, marker, expectedCommit, expectedCount) {
  const rows = text.split('\n').filter(line => line.includes(`| ${marker} |`));
  assert.equal(rows.length, 1, `${fileLabel} must contain exactly one "${marker}" row`);
  const match = rows[0].match(/^\|\s*Creator sync `([0-9a-f]{7,40})`\s*\|\s*[^|]+\|\s*(\d+)\s*\|$/);
  assert.ok(match, `${fileLabel} current baseline row format invalid: ${rows[0]}`);
  assert.equal(match[1], expectedCommit, `${fileLabel} current baseline commit drifted: got ${match[1]}, expected ${expectedCommit}`);
  assert.equal(Number(match[2]), expectedCount, `${fileLabel} current command count drifted: got ${match[2]}, expected ${expectedCount}`);
}

export function verifyBaseline({
  root = resolve(new URL('../', import.meta.url).pathname),
  baseline = BASELINE,
  checkClean = true,
  overrideTree,
  overrideHelp,
  overrideRegistered,
  overrideFileCount,
} = {}) {
  const read = rel => readFileSync(resolve(root, rel), 'utf8');
  const run = (bin, ...args) => execFileSync(bin, args, { cwd: root, encoding: 'utf8' }).trim();

  const tree = overrideTree ?? run('git', 'rev-parse', `HEAD:${MIRROR}`);
  assert.equal(tree, baseline.tree, `Review the new Creator tree before updating the baseline (got ${tree}, expected ${baseline.tree})`);

  if (checkClean) {
    assert.equal(run('git', 'status', '--porcelain', '--', MIRROR), '', 'Uncommitted Creator changes');
  }

  const fileCount = overrideFileCount ?? run('git', 'ls-tree', '-r', '--name-only', `HEAD:${MIRROR}`).split('\n').filter(Boolean).length;
  assert.equal(fileCount, baseline.fileCount, `Creator file count drifted (got ${fileCount}, expected ${baseline.fileCount})`);

  const help = overrideHelp ?? run(process.execPath, CLI, '--help');
  const advertised = names(help, /^  ([a-z][a-z0-9-]*)(?= {2,}| --| \[--|\s+\()/gm);
  let registered = overrideRegistered;
  if (!registered) {
    const cliSource = read(CLI);
    const direct = names(cliSource, /^    case '([a-z0-9-]+)':/gm);
    assert.ok(cliSource.includes("if (command === 'connect' || command === 'connection-status')"));
    direct.add('connect');
    direct.add('connection-status');
    registered = new Set([...direct, ...WORKFLOW_COMMANDS, ...TRANSFER_COMMANDS]);
  }
  assert.deepEqual([...advertised].sort(), [...registered].sort(), 'Help and CLI dispatch differ');
  assert.equal(registered.size, baseline.commands, `Registered command count drifted (got ${registered.size}, expected ${baseline.commands})`);

  const sample = 'node "$SKILL_DIR/scripts/makucut.mjs"\nnode "$SKILL_DIR/scripts/makucut.mjs" export-table\n';
  assert.deepEqual([...names(sample, EXAMPLE_PATTERN)].sort(), ['export-table'], 'Example parser regression');

  const readmeEn = read('README.md');
  const readmeCn = read('README-cn.md');
  const english = names(readmeEn, EXAMPLE_PATTERN);
  const chinese = names(readmeCn, EXAMPLE_PATTERN);
  assert.deepEqual(english, chinese, 'Quick starts differ');
  assert.deepEqual(english, new Set(baseline.readmeCommands), 'README quick-start commands drifted');
  checkCommandSet('README pair', english, advertised, baseline.readmeCommands.length);
  checkVersionStatusRow('README.md', readmeEn, 'Published install baseline', baseline.syncCommit, baseline.commands);
  checkVersionStatusRow('README-cn.md', readmeCn, '已发布安装基线', baseline.syncCommit, baseline.commands);

  checkCommandSet('SKILL.md', names(read(`${MIRROR}/SKILL.md`), EXAMPLE_PATTERN), advertised, baseline.skillExamples);
  checkCommandSet('references/work-format.md', names(read(`${MIRROR}/references/work-format.md`), EXAMPLE_PATTERN), advertised, baseline.formatExamples);

  const agents = read('AGENTS.md');
  const baselineLine = agents.match(/^Baseline: Creator sync `([0-9a-f]{7,40})`, Node\.js 22\+\./m);
  assert.ok(baselineLine, 'AGENTS.md missing Baseline line');
  assert.equal(baselineLine[1], baseline.syncCommit, `AGENTS.md Baseline sync commit drifted: got ${baselineLine[1]}, expected ${baseline.syncCommit}`);

  const treeLine = agents.match(/Creator sync `([0-9a-f]{7,40})` replaces tree `([0-9a-f]{40})`\s+with `([0-9a-f]{40})`\./);
  assert.ok(treeLine, 'AGENTS.md missing tree transition line');
  assert.equal(treeLine[1], baseline.syncCommit, `AGENTS.md maintainer sync commit drifted: got ${treeLine[1]}, expected ${baseline.syncCommit}`);
  assert.equal(treeLine[2], baseline.previousTree, `AGENTS.md previous tree drifted: got ${treeLine[2]}, expected ${baseline.previousTree}`);
  assert.equal(treeLine[3], baseline.tree, `AGENTS.md current tree drifted: got ${treeLine[3]}, expected ${baseline.tree}`);

  const fileCountLine = agents.match(/^All (\d+) files match the reviewed release snapshot\./m);
  assert.ok(fileCountLine, 'AGENTS.md missing file count line');
  assert.equal(Number(fileCountLine[1]), baseline.fileCount, `AGENTS.md file count drifted: got ${fileCountLine[1]}, expected ${baseline.fileCount}`);

  const expectLine = agents.match(/Expect (\d+) unique advertised commands matching dispatch, (\d+) shared README\s+commands, (\d+) Creator and (\d+) format example names, and (\d+) guidance names\./);
  assert.ok(expectLine, 'AGENTS.md missing Expect counts line');
  assert.equal(Number(expectLine[1]), baseline.commands, `AGENTS.md Expect commands drifted: got ${expectLine[1]}, expected ${baseline.commands}`);
  assert.equal(Number(expectLine[2]), baseline.readmeCommands.length, `AGENTS.md Expect README commands drifted: got ${expectLine[2]}, expected ${baseline.readmeCommands.length}`);
  assert.equal(Number(expectLine[3]), baseline.skillExamples, `AGENTS.md Expect Creator examples drifted: got ${expectLine[3]}, expected ${baseline.skillExamples}`);
  assert.equal(Number(expectLine[4]), baseline.formatExamples, `AGENTS.md Expect format examples drifted: got ${expectLine[4]}, expected ${baseline.formatExamples}`);
  assert.equal(Number(expectLine[5]), baseline.guidanceNames, `AGENTS.md Expect guidance names drifted: got ${expectLine[5]}, expected ${baseline.guidanceNames}`);

  const guide = agents.split('## Guide one decision at a time')[1]?.split('## Ownership')[0];
  assert.ok(guide, 'Missing guidance section');
  checkCommandSet('AGENTS.md', names(guide, /\x60([a-z][a-z-]*)\x60/g), advertised, baseline.guidanceNames);

  return {
    tree,
    fileCount,
    commands: registered.size,
    readmeCommands: english.size,
    skillExamples: baseline.skillExamples,
    formatExamples: baseline.formatExamples,
    guidanceNames: baseline.guidanceNames,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const result = verifyBaseline();
  console.log(`Creator ${result.tree} files ${result.fileCount} commands ${result.commands}`);
  console.log(`README pair ${result.readmeCommands}`);
  console.log(`SKILL.md ${result.skillExamples}`);
  console.log(`references/work-format.md ${result.formatExamples}`);
  console.log(`AGENTS.md ${result.guidanceNames}`);
}
