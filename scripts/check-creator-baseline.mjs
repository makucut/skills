import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TRANSFER_COMMANDS } from '../skills/makucut-creator/scripts/makucut-transfer.mjs';
import { WORKFLOW_COMMANDS } from '../skills/makucut-creator/scripts/makucut-workflows.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const mirror = 'skills/makucut-creator';
const cli = mirror + '/scripts/makucut.mjs';
const read = path => readFileSync(root + path, 'utf8');
const run = (bin, ...args) => execFileSync(bin, args, { cwd: root, encoding: 'utf8' }).trim();
const names = (text, pattern) => new Set(Array.from(text.matchAll(pattern), m => m[1]));
const tree = run('git', 'rev-parse', 'HEAD:' + mirror);
assert.equal(tree, '900a3c250ee9a77175c2a908f69f0f1823e3a582', 'Review the new Creator tree before updating the baseline');
assert.equal(run('git', 'status', '--porcelain', '--', mirror), '', 'Uncommitted Creator changes');

// Parse usage lines only. The explanatory sentence about two workflows is not a command.
const help = run(process.execPath, cli, '--help');
const advertised = names(help, /^  ([a-z][a-z0-9-]*)(?= {2,}| --| \[--|\s+\()/gm);
const direct = names(read(cli), /^    case '([a-z0-9-]+)':/gm);
assert.ok(read(cli).includes("if (command === 'connect' || command === 'connection-status')"));
direct.add('connect');
direct.add('connection-status');
const registered = new Set([...direct, ...WORKFLOW_COMMANDS, ...TRANSFER_COMMANDS]);
assert.deepEqual([...advertised].sort(), [...registered].sort(), 'Help and CLI dispatch differ');
assert.equal(registered.size, 70);
console.log('Creator', tree, 'commands', registered.size);

const examplePattern = /makucut\.mjs"?[^\S\r\n]+([a-z][a-z0-9-]*)/g;
const sample = 'node "$SKILL_DIR/scripts/makucut.mjs"\nnode "$SKILL_DIR/scripts/makucut.mjs" export-table\n';
const sampleCommands = names(sample, examplePattern);
assert.ok(!sampleCommands.has('node'), 'A newline must not turn node into a Creator command');
assert.deepEqual([...sampleCommands].sort(), ['export-table']);
const examples = path => names(read(path), examplePattern);
function check(label, commands, expected) {
  assert.ok(commands.size, label + ' has no command examples');
  for (const name of commands) assert.ok(advertised.has(name), label + ' unknown command: ' + name);
  assert.equal(commands.size, expected, label + ' coverage changed');
  console.log(label, commands.size);
}

const english = examples('README.md');
const chinese = examples('README-cn.md');
assert.deepEqual(english, chinese, 'Quick starts differ');
assert.deepEqual(english, new Set(['connect', 'manifest', 'whoami']));
check('README pair', english, 3);
for (const [file, count] of [['SKILL.md', 43], ['references/work-format.md', 10]]) {
  check(file, examples(mirror + '/' + file), count);
}
const guide = read('AGENTS.md').split('## Guide one decision at a time')[1]?.split('## Ownership')[0];
assert.ok(guide, 'Missing guidance section');
check('AGENTS.md', names(guide, /\x60([a-z][a-z-]*)\x60/g), 29);
