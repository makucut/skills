import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMakucutClient } from '../scripts/makucut-client.mjs';

const cli = fileURLToPath(new URL('../scripts/makucut.mjs', import.meta.url));
const units = Array.from({ length: 9 }, (_, i) => ({ id: 'u' + (i + 1), shots: [] }));
const mock = `
  const work = { revision: 7, units: ${JSON.stringify(units)} };
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname.replace('/api/v1/works/wrk_test', '');
    console.error('REQUEST ' + init.method + ' ' + path);
    if (init.method === 'GET' && !path) return Response.json({ work });
    if (path === '/units') return Response.json({ unit: { id: 'new' }, revision: 8 });
    if (path.endsWith('/shots')) return Response.json({ shot: {}, revision: 9 });
    if (path.endsWith('/generate')) return Response.json({ job: { id: 'job_test', status: 'succeeded' } });
    throw Error('Unexpected request');
  };
`;

for (const local of [true, false]) {
  test('split-shots scope: ' + (local ? 'local result' : 'platform'), async t => {
    const dir = mkdtempSync(join(tmpdir(), 'split-shots-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const home = join(dir, 'home');
    mkdirSync(home);
    const result = join(dir, 'result.json');
    writeFileSync(result, JSON.stringify({ units: [{ title: 'new', shots: [{ title: 'shot' }] }] }));
    function run(args, confirmed = true) {
      const child = spawnSync(process.execPath, [
        '--import', 'data:text/javascript,' + encodeURIComponent(mock), cli,
        'split-shots', '--work-id', 'wrk_test', '--base-url', 'https://example.invalid',
        '--revision', '7', '--json', JSON.stringify({ confirmPlatform: confirmed }),
        ...(local ? ['--local-result-file', result] : ['--execution-mode', 'platform']), ...args,
      ], { encoding: 'utf8', env: { HOME: home, MAKUCUT_LIVE_TESTS: '0' } });
      assert.ifError(child.error);
      const calls = child.stderr.split('\n').filter(s => s.startsWith('REQUEST '));
      return { status: child.status, calls, writes: calls.filter(s => s.startsWith('REQUEST POST')),
        output: child.stderr + child.stdout };
    }
    for (const args of [['--unit-id'], ['--unit-id='], ['--unit-id', ''], ['--unit-id', ' \t '],
      ['--unit-id=', '--output', 'json'], ['--unit-id', '--unit-id=u7']]) {
      const bad = run(args);
      assert.deepEqual(bad.calls, [], JSON.stringify(bad));
      assert.equal(bad.status, 1);
      assert.match(bad.output, /--unit-id.*单元 ID/);
    }
    const suffix = local ? '/shots' : '/shots/generate';
    const selected = run(['--unit-id', 'u7']);
    assert.equal(selected.status, 0, selected.output);
    assert.deepEqual(selected.writes, ['REQUEST POST /units/u7' + suffix]);
    const unknown = run(['--unit-id=u0']);
    assert.equal(unknown.status, 1);
    assert.match(unknown.output, /selected unit does not exist/);
    assert.deepEqual(unknown.writes, []);
    const omitted = run([]);
    assert.equal(omitted.status, 0, omitted.output);
    assert.deepEqual(omitted.writes, local ? ['REQUEST POST /units', 'REQUEST POST /units/new/shots']
      : units.map(u => 'REQUEST POST /units/' + u.id + suffix));
    if (local) {
      writeFileSync(result, JSON.stringify({ units: [{ shots: [{}] }, { shots: [{}] }] }));
      const multiple = run(['--unit-id=u7']);
      assert.equal(multiple.status, 1);
      assert.match(multiple.output, /Return one unit/);
      assert.deepEqual(multiple.writes, []);
    } else for (const args of [[], ['--unit-id=u7']]) {
      const pending = run(args, false);
      assert.match(pending.output, /needs_platform_confirmation/);
      assert.deepEqual(pending.calls, []);
    }
  });
}

test('split-shots client rejects blank IDs before account or revision reads', async () => {
  let calls = 0;
  const client = createMakucutClient({ fetchImpl: async () => { calls++; throw Error('Unexpected fetch'); } });
  for (const unitId of ['', '  ', true, null]) {
    await assert.rejects(client.workflows['split-shots']({ workId: 'wrk_test', unitId }), /unitId/);
  }
  assert.equal(calls, 0);
});
