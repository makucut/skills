import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = join(__dirname, '..');

test('reference-prompts only downgrades membership_required 403 and keeps other 403 errors', async (t) => {
  const configHome = await mkdtemp(join(tmpdir(), 'makucut-ref-prompts-'));
  t.after(() => rm(configHome, { recursive: true, force: true }));

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method !== 'GET' || !url.pathname.endsWith('/reference-prompts')) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    if (url.pathname.endsWith('/wrk_member/reference-prompts')) {
      res.writeHead(403);
      res.end(JSON.stringify({
        error: {
          code: 'FORBIDDEN',
          message: '平台参考提示词仅对有效会员开放；您仍可直接一键生成或自行编写提示词。',
          reason: 'membership_required',
        },
      }));
      return;
    }
    res.writeHead(403);
    res.end(JSON.stringify({
      error: { code: 'FORBIDDEN', message: 'Delegation forbidden', field: 'workOps' },
    }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const run = async (workId) => {
    const result = await execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), 'reference-prompts', '--work-id', workId,
      '--stage', 'firstFrame', '--output', 'json',
    ], {
      env: {
        ...process.env, XDG_CONFIG_HOME: configHome,
        MAKUCUT_BASE_URL: `http://127.0.0.1:${server.address().port}`,
        MAKUCUT_TOKEN: 'mc_dlg_ref_prompts_fixture', MAKUCUT_BASIC_AUTH: '',
      },
    }).catch((error) => error);
    assert.doesNotMatch(String(result.stdout) + String(result.stderr), /mc_dlg_ref_prompts_fixture/);
    return result;
  };

  const downgraded = await run('wrk_member');
  assert.equal(downgraded.code ?? 0, 0);
  const success = JSON.parse(downgraded.stdout);
  assert.equal(success.ok, true);
  assert.equal(success.data.available, false);
  assert.equal(success.data.reason, 'membership_required');
  assert.match(success.data.message, /自行编写/);

  const forbidden = await run('wrk_forbidden');
  assert.equal(forbidden.code, 1);
  const failure = JSON.parse(forbidden.stdout);
  assert.equal(failure.ok, false);
  assert.equal(failure.error.code, 'FORBIDDEN');
  assert.match(failure.error.message, /Delegation forbidden/);
});
