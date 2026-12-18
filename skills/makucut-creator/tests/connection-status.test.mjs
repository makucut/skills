import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const cli = fileURLToPath(new URL('../scripts/makucut.mjs', import.meta.url));
const origin = 'https://creator.invalid:8443';
const token = 'mc_dlg_only_a_synthetic_value';
const basic = 'sample-user:sample-password';
const encoded = Buffer.from(basic).toString('base64');
const secrets = [token, basic, encoded, Buffer.from(token).toString('base64'), ...basic.split(':'),
  'url-user', 'url-password', 'path-private', 'query-private', 'fragment-private', 'private-identity'];
const site = 'https://url-user:url-password@creator.invalid:8443/path-private?key=query-private#fragment-private';
const identity = { authenticated: true, user: { id: 'private-identity' } };

for (const [label, status, options] of [
  ['no file', 'missing_config', { missing: true }],
  ['missing token', 'missing_config', { token: '' }],
  ['missing site', 'missing_config', { site: '' }],
  ['invalid site', 'missing_config', { site: 'file:///path-private' }],
  ['verified identity', 'connected', { body: identity }],
  ['anonymous', 'unknown', { body: { authenticated: false, user: null } }],
  ['identity absent', 'unknown', { body: { authenticated: true, user: {} } }],
  ['no evidence', 'unknown', { code: 401 }],
  ['forbidden', 'unknown', { code: 403 }],
  ['bearer challenge', 'unknown', { code: 401, challenge: 'Bearer realm="sample-user"' }],
  ['gateway challenge', 'gateway_blocked', { code: 401, challenge: 'Basic realm="sample-user"' }],
  ['unexpected page', 'unknown', { code: 200, html: true }],
  ['redirect', 'unknown', { code: 302 }],
  ['network error', 'unreachable', { offline: true }],
]) {
  test('connection-status: ' + label, async t => {
    const home = await mkdtemp(join(tmpdir(), 'creator-status-'));
    t.after(() => rm(home, { recursive: true, force: true }));
    const dir = join(home, '.config', 'makucut');
    const path = join(dir, 'creator.env');
    const config = ['MAKUCUT_BASE_URL=' + (options.site ?? site), 'MAKUCUT_TOKEN=' + (options.token ?? token),
      'MAKUCUT_BASIC_AUTH=' + basic].join('\n');
    if (!options.missing) {
      await mkdir(dir, { recursive: true });
      await writeFile(path, config, { mode: 0o600 });
    }
    const before = options.missing ? null : await stat(path);
    // An in-process fetch stub prevents any real network access, including on regressions.
    const stub = join(home, 'stub.mjs');
    await writeFile(stub, `
      import assert from 'node:assert/strict';
      const options = ${JSON.stringify(options)};
      const secret = ${JSON.stringify(secrets.join(' '))};
      let calls = 0;
      globalThis.fetch = async (url, init) => {
        calls++;
        if (url !== '${origin}/api/v1/me' || init.method !== 'GET' || init.body != null ||
            init.redirect !== 'manual' || init.headers.get('Authorization') !== 'Basic ${encoded}' ||
            init.headers.get('X-Makucut-Authorization') !== 'Bearer ${token}') process.exitCode = 10;
        if (options.offline) throw new Error(secret);
        const body = options.html ? secret : JSON.stringify(options.body ?? { error: { message: secret } });
        return new Response(body, { status: options.code ?? 200,
          headers: options.challenge ? { 'www-authenticate': options.challenge } : {} });
      };
      process.on('exit', () => assert.equal(calls, ${status === 'missing_config' ? 0 : 1}));
    `);
    const { stdout, stderr } = await promisify(execFile)(process.execPath,
      ['--import', stub, cli, 'connection-status', '--output', 'json'], { env: { HOME: home } });
    for (const value of secrets) assert.equal((stdout + stderr).includes(value), false);
    assert.equal(stderr, '');
    const output = JSON.parse(stdout);
    assert.equal(output.command, 'connection-status');
    assert.equal(output.ok, true);
    assert.equal(output.connected, status === 'connected');
    assert.equal(output.data.status, status);
    assert.equal(output.data.hasToken, !options.missing && options.token !== '');
    assert.equal(output.data.origin, options.missing || options.site !== undefined ? null : origin);
    assert.ok(output.data.recovery);
    assert.deepEqual(Object.keys(output.data).sort(), ['hasToken', 'origin', 'recovery', 'status']);
    if (options.missing) assert.deepEqual(await readdir(home), ['stub.mjs']);
    else {
      assert.deepEqual(await readdir(dir), ['creator.env']);
      assert.equal(await readFile(path, 'utf8'), config);
      const after = await stat(path);
      assert.equal(after.ino, before.ino);
      assert.equal(after.mtimeMs, before.mtimeMs);
    }
  });
}
