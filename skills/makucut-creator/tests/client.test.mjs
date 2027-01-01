import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { createMakucutClient, inferDefaultAssetRole, MakucutApiError } from '../scripts/makucut-client.mjs';

// Never let a developer's saved site or token override the loopback fixtures.
const configHome = await mkdtemp(join(tmpdir(), 'makucut-isolated-cli-'));
after(() => rm(configHome, { recursive: true, force: true }));
const execFileAsync = promisify(execFile);

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = join(__dirname, '..');

test('CLI transfer falls back to the default site and isolates each connection', async (t) => {
  const fixture = await transferFixture(t);
  const { source, target, bundle, status } = fixture;
  const emptyConfig = join(fixture.directory, 'empty.env');
  await writeFile(emptyConfig, 'MAKUCUT_BASE_URL=" "\nMAKUCUT_TOKEN=""\n');
  const defaultExport = await fixture.run(['export-work', '--work-id', source.id, '--out', fixture.directory + '/exported'], {
    MAKUCUT_TOKEN: source.token,
  }, [fixture.request(source, 'GET', source.manifest, bundle, { baseUrl: 'https://makucut.com', basicAuth: null })]);
  assert.equal(defaultExport.code, 0);
  assert.equal(defaultExport.output.workId, source.id);

  const defaultImport = await fixture.run(['import-work', '--bundle', fixture.bundlePath, '--config', emptyConfig], {
    MAKUCUT_TOKEN: target.token,
  }, fixture.importRequests(true, { baseUrl: 'https://makucut.com', basicAuth: null }));
  assert.equal(defaultImport.code, 0);
  assert.equal(defaultImport.output.consistent, true);

  const sourceConfig = join(fixture.directory, 'source.env');
  const targetConfig = join(fixture.directory, 'target.env');
  await writeFile(sourceConfig, `MAKUCUT_BASE_URL=${source.baseUrl}\nMAKUCUT_TOKEN=${source.token}\n`);
  await writeFile(targetConfig, `MAKUCUT_BASE_URL=${target.baseUrl}\n`);
  const transferred = await fixture.run([
    'transfer-work', '--work-id', source.id, '--out', fixture.bundlePath, '--output', 'json',
    '--source-base-url', source.baseUrl, '--source-config', sourceConfig, '--target-config', targetConfig,
  ], {
    MAKUCUT_SOURCE_BASIC_AUTH: source.basicAuth,
    MAKUCUT_TARGET_TOKEN: target.token,
    MAKUCUT_BASE_URL: source.baseUrl,
    MAKUCUT_TOKEN: source.token,
    MAKUCUT_BASIC_AUTH: source.basicAuth,
  }, [fixture.request(source, 'GET', source.manifest, bundle), ...fixture.importRequests(true, { basicAuth: null })]);
  assert.equal(transferred.code, 0);
  assert.equal(transferred.output.ok, true);
  assert.equal(transferred.output.data.bundleId, status.bundleId);

  const fallback = await fixture.run([
    'verify-work', '--bundle', fixture.bundlePath, '--work-id', target.id,
    '--target-base-url', ' ', '--target-config', emptyConfig,
  ], { MAKUCUT_TARGET_BASE_URL: ' ', MAKUCUT_BASE_URL: target.baseUrl, MAKUCUT_TOKEN: target.token }, [
    fixture.request(target, 'GET', target.verify, { ...status, consistent: true }, { basicAuth: null }),
  ]);
  assert.equal(fallback.code, 0);
  assert.equal(fallback.output.consistent, true);

  const blocked = await fixture.run([
    'import-work', '--bundle', fixture.bundlePath, '--target-config', targetConfig, '--output', 'json',
  ], { MAKUCUT_BASE_URL: source.baseUrl, MAKUCUT_TOKEN: source.token, MAKUCUT_BASIC_AUTH: source.basicAuth }, []);
  assert.equal(blocked.code, 1);
  assert.equal(blocked.output.ok, false);
});

test('CLI reports transfer mismatches with an unsuccessful envelope and exit code', async (t) => {
  const fixture = await transferFixture(t);
  const { source, target, bundle, status } = fixture;
  const env = {
    MAKUCUT_SOURCE_BASE_URL: source.baseUrl, MAKUCUT_SOURCE_TOKEN: source.token,
    MAKUCUT_TARGET_BASE_URL: target.baseUrl, MAKUCUT_TARGET_TOKEN: target.token,
    MAKUCUT_SOURCE_BASIC_AUTH: source.basicAuth, MAKUCUT_TARGET_BASIC_AUTH: target.basicAuth,
  };
  for (const [args, requests] of [
    [['import-work', '--bundle', fixture.bundlePath], fixture.importRequests(false)],
    [['transfer-work', '--work-id', source.id, '--out', fixture.bundlePath], [
      fixture.request(source, 'GET', source.manifest, bundle), ...fixture.importRequests(false),
    ]],
    [['verify-work', '--work-id', target.id, '--bundle', fixture.bundlePath], [
      fixture.request(target, 'GET', target.verify, fixture.report(false)),
    ]],
  ]) {
    for (const flags of [['--output', 'json'], ['--output', 'json', '--quiet'],
      ['--output', 'json', '--select', 'workId'], ['--select', 'workId']]) {
      const { code, output } = await fixture.run([...args, ...flags], env, requests);
      assert.equal(code, 2);
      assert.equal(output.ok, false);
      assert.equal(output.workId, target.id);
      assert.equal(output.error.code, 'TRANSFER_INCONSISTENT');
      assert.deepEqual(output.error.context, {
        consistent: false, complete: true, bundleId: status.bundleId,
        mismatchedPaths: ['audioMaster'], missingFiles: ['med_missing00001'],
      });
    }
  }
});

async function transferFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'makucut-transfer-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = {
    baseUrl: 'https://source.example.invalid', id: 'wrk_source0000001',
    token: 'mc_dlg_fixture_source', basicAuth: 'source:fixture-source-secret',
    manifest: '/api/v1/works/wrk_source0000001/transfer-manifest',
  };
  const target = {
    baseUrl: 'https://target.example.invalid', id: 'wrk_target0000001',
    token: 'mc_dlg_fixture_target', basicAuth: 'target:fixture-target-secret',
    verify: '/api/v1/work-transfers/wrk_target0000001/verify',
  };
  const bundle = { files: [], version: 1, work: { id: source.id, revision: 7 } };
  const bundleId = createHash('sha256').update(JSON.stringify(bundle)).digest('hex');
  const status = { bundleId, workId: target.id, missingFiles: [] };
  const report = (consistent) => ({ ...status, complete: true, consistent,
    missingFiles: consistent ? [] : ['med_missing00001'],
    mismatchedPaths: consistent ? [] : ['audioMaster', 'https://example.invalid/secret'],
    warnings: consistent ? [] : [`Basic ${Buffer.from(target.basicAuth).toString('base64')} ${target.token}`],
  });
  const bundlePath = join(directory, 'bundle');
  await mkdir(join(bundlePath, 'media'), { recursive: true });
  await writeFile(join(bundlePath, 'bundle.json'), JSON.stringify(bundle));
  const callsPath = join(directory, 'calls.jsonl');
  const mockPath = join(directory, 'mock-fetch.mjs');
  await writeFile(mockPath, `
    import { appendFileSync } from 'node:fs';
    const requests = JSON.parse(process.env.MOCK_TRANSFER_REQUESTS);
    globalThis.fetch = async (url, init) => {
      const step = requests.shift();
      const matched = step?.url === url && step.method === init.method &&
        step.authorization === init.headers.get('authorization') &&
        step.delegation === init.headers.get('x-makucut-authorization');
      appendFileSync(process.env.MOCK_TRANSFER_CALLS, JSON.stringify({ url, matched }) + '\\n');
      if (!matched) throw new Error('Unexpected mock transfer request');
      return Response.json(step.response);
    };
  `);
  const request = (site, method, path, response, overrides) => {
    const { baseUrl, token, basicAuth } = { ...site, ...overrides };
    return { method, url: baseUrl + path, response,
      authorization: basicAuth ? `Basic ${Buffer.from(basicAuth).toString('base64')}` : `Bearer ${token}`,
      delegation: basicAuth ? `Bearer ${token}` : null,
    };
  };
  return {
    directory, source, target, bundlePath, bundle, status, request, report,
    importRequests: (consistent, overrides) => [
      request(target, 'POST', '/api/v1/work-transfers', status, overrides),
      request(target, 'POST', `/api/v1/work-transfers/${target.id}/complete`, report(consistent), overrides),
    ],
    async run(args, env, requests) {
      await writeFile(callsPath, '');
      const result = await execFileAsync(process.execPath, [
        '--import', mockPath, join(SKILL_ROOT, 'scripts/makucut.mjs'), ...args,
      ], { env: { ...env, XDG_CONFIG_HOME: directory, MOCK_TRANSFER_CALLS: callsPath,
        MOCK_TRANSFER_REQUESTS: JSON.stringify(requests), MAKUCUT_LIVE_TESTS: '0' } }).catch((error) => error);
      const calls = (await readFile(callsPath, 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
      assert.deepEqual(calls, requests.map(({ url }) => ({ url, matched: true })));
      assert.doesNotMatch(result.stdout + result.stderr, /mc_dlg_fixture|fixture-.*-secret|Basic [A-Za-z0-9+/]+/);
      return { code: result.code ?? 0, output: JSON.parse(result.stdout) };
    },
  };
}

test('CLI deletes and reorders units and shots with the supplied revision', async (t) => {
  const work = '/api/v1/works/wrk_test';
  const unit = work + '/units/uni_test';
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    calls.push({
      method: req.method, path: req.url, revision: req.headers['if-match'],
      body: rawBody ? JSON.parse(rawBody) : null,
    });
    res.setHeader('content-type', 'application/json');
    if (req.headers['if-match'] === '"1"') {
      res.writeHead(409);
      res.end(JSON.stringify({ error: { code: 'REVISION_CONFLICT', message: 'Stale revision' } }));
      return;
    }
    res.end(JSON.stringify({ ok: true, revision: 7 + calls.length }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const run = (...args) => execFileAsync(process.execPath, [
    join(SKILL_ROOT, 'scripts/makucut.mjs'), ...args, '--work-id', 'wrk_test',
  ], {
    env: {
      ...process.env, XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: 'http://127.0.0.1:' + server.address().port,
      MAKUCUT_TOKEN: 'mc_dlg_test', MAKUCUT_BASIC_AUTH: '',
    },
  });

  const unitOrder = ['uni_next', 'uni_test'];
  const shotOrder = ['sht_next', 'sht_test'];
  const commands = [
    ['reorder-units', '--json', JSON.stringify({ unitIds: unitOrder })],
    ['reorder-shots', '--unit-id', 'uni_test', '--json', JSON.stringify({ shotIds: shotOrder })],
    ['delete-shot', '--unit-id', 'uni_test', '--shot-id', 'sht_test'],
    ['delete-unit', '--unit-id', 'uni_test'],
  ];
  for (const [i, args] of commands.entries()) {
    const { stdout } = await run(...args, '--revision', String(7 + i));
    assert.deepEqual(JSON.parse(stdout), { ok: true, revision: 8 + i });
  }
  assert.deepEqual(calls, [
    { method: 'PUT', path: work + '/units/order', revision: '"7"', body: { unitIds: unitOrder, revision: 7 } },
    { method: 'PUT', path: unit + '/shots/order', revision: '"8"', body: { shotIds: shotOrder, revision: 8 } },
    { method: 'DELETE', path: unit + '/shots/sht_test', revision: '"9"', body: null },
    { method: 'DELETE', path: unit, revision: '"10"', body: null },
  ]);

  await assert.rejects(run(...commands[3], '--revision'), /--revision/);
  assert.equal(calls.length, 4, 'missing revision must not send a write request');
  await assert.rejects(run(...commands[3], '--revision', '1'), /409.*REVISION_CONFLICT/);
  assert.equal(calls.length, 5, 'revision conflicts are not retried');
});


// Minimal valid 1x1 PNG binary
const TINY_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
);

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('getManifest fetches /api/v1/agent/manifest anonymously without Authorization header', async () => {
  const calls = [];
  const client = createMakucutClient({
    baseUrl: 'https://studio.makucut.com/',
    token: 'mc_dlg_secret_should_not_be_sent_on_manifest',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({
        contractVersion: 1,
        schemaVersion: 1,
        safeDefaults: {
          genre: 'other',
          directorStyle: 'other',
          subType: 'narration',
          aspectRatio: '9:16',
        },
      });
    },
  });

  const manifest = await client.getManifest();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://studio.makucut.com/api/v1/agent/manifest');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.get('authorization'), null);
  assert.equal(manifest.safeDefaults.genre, 'other');
});

test('sends Authorization: Bearer mc_dlg_* and Idempotency-Key + If-Match on generation calls', async () => {
  const calls = [];
  const client = createMakucutClient({
    baseUrl: 'https://studio.makucut.com',
    token: 'mc_dlg_testToken123456',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ job: { id: 'job_01JFK9E6V9W2X5Y8', status: 'queued' }, replayed: false }, 202);
    },
  });

  const res = await client.generateShots('wrk_01JFK8X2M9Q4R7T2', 'uni_01JFK9A0B1C2D3E4', 5, {
    mode: 'storyboard_and_frames',
    scope: 'missing',
  });

  assert.equal(res.job.id, 'job_01JFK9E6V9W2X5Y8');
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://studio.makucut.com/api/v1/works/wrk_01JFK8X2M9Q4R7T2/units/uni_01JFK9A0B1C2D3E4/shots/generate',
  );
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.get('authorization'), 'Bearer mc_dlg_testToken123456');
  assert.equal(calls[0].init.headers.get('if-match'), '"5"');
  const idemKey = calls[0].init.headers.get('idempotency-key');
  assert.ok(idemKey && idemKey.length >= 16, 'expected non-empty Idempotency-Key');

  const parsedBody = JSON.parse(calls[0].init.body);
  assert.equal(parsedBody.revision, 5);
  assert.equal(parsedBody.mode, 'storyboard_and_frames');
});

test('separates gateway basic auth from delegated bearer auth', async () => {
  const calls = [];
  const client = createMakucutClient({
    baseUrl: 'https://studio.makucut.com',
    token: 'mc_dlg_testToken123456',
    basicAuth: 'test@example.com:private-stage-password',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ works: [], total: 0 });
    },
  });

  await client.listWorks();
  const headers = calls[0].init.headers;
  assert.equal(
    headers.get('authorization'),
    `Basic ${Buffer.from('test@example.com:private-stage-password').toString('base64')}`,
  );
  assert.equal(headers.get('x-makucut-authorization'), 'Bearer mc_dlg_testToken123456');
  assert.equal(headers.get('proxy-authorization'), null);
});

test('uploadShotMedia uploads multipart FormData from a real temp PNG file', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'makucut-skill-test-'));
  const pngPath = join(tempDir, 'frame-01.png');
  await writeFile(pngPath, TINY_PNG_BYTES);

  try {
    const calls = [];
    const client = createMakucutClient({
      baseUrl: 'https://studio.makucut.com',
      token: 'mc_dlg_uploadTest9999',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return jsonResponse({
          shot: { id: 'sht_01JFK9C8F1G4H7J0', stale: false },
          file: { fileId: 'med_01JFK9C8F1G4H7J0', mimeType: 'image/png', byteSize: TINY_PNG_BYTES.length },
          revision: 6,
          mediaUrl: '/api/v1/works/wrk_01JFK8X2M9Q4R7T2/media/med_01JFK9C8F1G4H7J0',
        });
      },
    });

    const res = await client.uploadShotMedia(
      'wrk_01JFK8X2M9Q4R7T2',
      'uni_01JFK9A0B1C2D3E4',
      'sht_01JFK9C8F1G4H7J0',
      pngPath,
      { revision: 5, slot: 'referenceFrame' },
    );

    assert.equal(res.revision, 6);
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].url,
      'https://studio.makucut.com/api/v1/works/wrk_01JFK8X2M9Q4R7T2/units/uni_01JFK9A0B1C2D3E4/shots/sht_01JFK9C8F1G4H7J0/upload',
    );
    assert.equal(calls[0].init.headers.get('authorization'), 'Bearer mc_dlg_uploadTest9999');
    assert.equal(calls[0].init.headers.get('if-match'), '"5"');
    assert.ok(calls[0].init.body instanceof FormData, 'expected multipart FormData body');

    const fd = calls[0].init.body;
    assert.equal(fd.get('slot'), 'referenceFrame');
    await client.uploadShotMedia('wrk_test', 'uni_test', 'sht_test', pngPath, { revision: 6, slot: 'endFrame' });
    assert.equal(calls[1].init.body.get('slot'), 'endFrame');
    assert.equal(fd.get('revision'), '5');
    const uploadedFile = fd.get('file');
    assert.ok(uploadedFile instanceof Blob, 'expected file field to be a Blob/File');
    assert.equal(uploadedFile.type, 'image/png');
    const uploadedBytes = Buffer.from(await uploadedFile.arrayBuffer());
    assert.deepEqual(uploadedBytes, TINY_PNG_BYTES);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('waitJob stops immediately on pending_reconcile without retrying', async () => {
  let fetchCount = 0;
  const client = createMakucutClient({
    baseUrl: 'https://studio.makucut.com',
    token: 'mc_dlg_reconcileTest01',
    fetchImpl: async () => {
      fetchCount += 1;
      return jsonResponse({
        job: {
          id: 'job_01JFK9E6V9W2X5Y8',
          status: 'pending_reconcile',
        },
      });
    },
  });

  const outcome = await client.waitJob('job_01JFK9E6V9W2X5Y8', { intervalMs: 10, timeoutMs: 200 });
  assert.equal(fetchCount, 1, 'waitJob MUST NOT retry or keep polling once pending_reconcile is seen');
  assert.equal(outcome.status, 'pending_reconcile');
  assert.equal(outcome.needsReconcile, true);
  assert.equal(outcome.terminal, false);
  assert.equal(outcome.job.id, 'job_01JFK9E6V9W2X5Y8');
});

test('waitJob polls until succeeded terminal status', async () => {
  const statuses = ['queued', 'running', 'succeeded'];
  let idx = 0;
  const client = createMakucutClient({
    baseUrl: 'https://studio.makucut.com',
    token: 'mc_dlg_pollTest01',
    fetchImpl: async () => {
      const status = statuses[Math.min(idx, statuses.length - 1)];
      idx += 1;
      return jsonResponse({ job: { id: 'job_01JFK9E6V9W2X5Y9', status } });
    },
  });

  const outcome = await client.waitJob('job_01JFK9E6V9W2X5Y9', { intervalMs: 10, timeoutMs: 500 });
  assert.equal(idx, 3);
  assert.equal(outcome.status, 'succeeded');
  assert.equal(outcome.terminal, true);
  assert.equal(outcome.needsReconcile, false);
});

test('getAsrQuota and getPaymentsCatalog issue authenticated GET requests to billing/payments endpoints', async () => {
  const calls = [];
  const client = createMakucutClient({
    baseUrl: 'https://api.example.test/',
    token: 'mc_dlg_quotaCatalog01',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/api/v1/billing/asr-quota')) {
        return jsonResponse({
          freeQuota: 10,
          freeUsed: 10,
          freeRemaining: 0,
          paidRemaining: 7,
          totalRemaining: 7,
          updatedAt: '2026-12-06T00:00:00.000Z',
        });
      }
      return jsonResponse({
        enabled: true,
        skus: [
          { id: 'pack_990', label: 'US$9.90', credits: 120, amountCents: 990, currency: 'USD' },
        ],
      });
    },
  });

  const quota = await client.getAsrQuota();
  const catalog = await client.getPaymentsCatalog();

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://api.example.test/api/v1/billing/asr-quota');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.get('authorization'), 'Bearer mc_dlg_quotaCatalog01');
  assert.equal(quota.totalRemaining, 7);

  assert.equal(calls[1].url, 'https://api.example.test/api/v1/payments/catalog');
  assert.equal(calls[1].init.method, 'GET');
  assert.equal(calls[1].init.headers.get('authorization'), 'Bearer mc_dlg_quotaCatalog01');
  assert.equal(catalog.skus[0].id, 'pack_990');
});

test('createCheckout POSTs sku/returnUrl with Idempotency-Key, Origin and auth', async () => {
  const calls = [];
  const client = createMakucutClient({
    baseUrl: 'https://studio.makucut.com/',
    token: 'mc_dlg_checkoutTest01',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse(
        { orderId: 'ord_01JFKCHECKOUT0001', checkoutUrl: 'https://checkout.creem.io/session/test' },
        201,
      );
    },
  });

  const res = await client.createCheckout({ sku: 'pack_990' });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://studio.makucut.com/api/v1/payments/checkout');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.get('authorization'), 'Bearer mc_dlg_checkoutTest01');
  assert.equal(calls[0].init.headers.get('origin'), 'https://studio.makucut.com');
  const idemKey = calls[0].init.headers.get('idempotency-key');
  assert.ok(idemKey && idemKey.length >= 16, 'expected non-empty Idempotency-Key');
  assert.deepEqual(JSON.parse(calls[0].init.body), { sku: 'pack_990', returnUrl: '/me' });
  assert.equal(res.orderId, 'ord_01JFKCHECKOUT0001');
  assert.equal(res.checkoutUrl, 'https://checkout.creem.io/session/test');
});

test('createCheckout normalizes an explicit origin and keeps a custom returnUrl', async () => {
  const calls = [];
  const client = createMakucutClient({
    baseUrl: 'http://127.0.0.1:5206',
    token: 'mc_dlg_checkoutTest02',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ orderId: 'ord_01JFKCHECKOUT0002', checkoutUrl: 'https://checkout.creem.io/x' }, 201);
    },
  });

  await client.createCheckout({
    sku: 'pack_1990',
    returnUrl: '/pricing?from=agent',
    origin: 'https://makucut.com/studio/',
  });

  assert.equal(calls[0].init.headers.get('origin'), 'https://makucut.com');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    sku: 'pack_1990',
    returnUrl: '/pricing?from=agent',
  });
});

test('MakucutApiError preserves the ASR quota exhaustion context from a 402 response', async () => {
  const client = createMakucutClient({
    baseUrl: 'https://studio.makucut.com',
    token: 'mc_dlg_asr402Test01',
    fetchImpl: async () =>
      jsonResponse(
        {
          error: {
            code: 'INSUFFICIENT_CREDITS',
            message: 'ASR 转字幕次数已到限额，购买积分包后可恢复额度。',
            reason: 'asr_quota_exhausted',
            feature: 'asr',
            freeRemaining: 0,
            paidRemaining: 0,
            catalogEndpoint: '/api/v1/payments/catalog',
            checkoutEndpoint: '/api/v1/payments/checkout',
          },
        },
        402,
      ),
  });

  await assert.rejects(
    client.generateSubtitles('wrk_01JFK8X2M9Q4R7T2', 3, { source: 'voice', language: 'zh' }),
    (err) => {
      assert.ok(err instanceof MakucutApiError);
      assert.equal(err.status, 402);
      assert.equal(err.code, 'INSUFFICIENT_CREDITS');
      assert.equal(err.message, 'ASR 转字幕次数已到限额，购买积分包后可恢复额度。');
      assert.equal(err.context.reason, 'asr_quota_exhausted');
      assert.equal(err.context.feature, 'asr');
      assert.equal(err.context.catalogEndpoint, '/api/v1/payments/catalog');
      assert.equal(err.context.checkoutEndpoint, '/api/v1/payments/checkout');
      return true;
    },
  );
});

test('SKILL.md and references/work-format.md contain zero internal prompt leakage', async () => {
  const skillDoc = await readFile(join(SKILL_ROOT, 'SKILL.md'), 'utf8');
  const formatDoc = await readFile(join(SKILL_ROOT, 'references', 'work-format.md'), 'utf8');
  const combined = `${skillDoc}\n${formatDoc}`;

  // Ensure required high-level contract guidance is present
  assert.match(skillDoc, /\/api\/v1\/agent\/manifest/);
  assert.match(skillDoc, /pending_reconcile/);
  assert.match(skillDoc, /"other"/);
  assert.match(skillDoc, /\$\{SKILL_DIR\}\/scripts\/makucut\.mjs/);
  assert.doesNotMatch(skillDoc, /\bnode scripts\/makucut\.mjs\b/);
  assert.match(skillDoc, /\$\{MAKUCUT_BASE_URL\}\/studio\//);
  assert.match(skillDoc, /export-video-pack/);
  assert.match(skillDoc, /--visibility/);
  assert.match(formatDoc, /schemaVersion/);
  assert.match(formatDoc, /audioMaster/);
  assert.match(formatDoc, /10 MiB/);
  assert.match(formatDoc, /20 MiB/);
  assert.match(formatDoc, /h5_only/);
  assert.match(formatDoc, /allowDownloadAndCopy/);
  assert.match(formatDoc, /\/api\/v1\/creator\/delegations/);
  assert.match(skillDoc, /asr_quota_exhausted/);
  assert.match(skillDoc, /payments-catalog/);
  assert.match(skillDoc, /create-checkout/);
  assert.match(skillDoc, /storyboard_only/);
  assert.match(formatDoc, /\/api\/v1\/billing\/asr-quota/);
  assert.match(formatDoc, /asr_quota_exhausted/);
  assert.match(formatDoc, /ASR 转字幕次数已到限额，购买积分包后可恢复额度。/);
  assert.match(formatDoc, /"feature": "asr"/);
  assert.match(formatDoc, /"catalogEndpoint": "\/api\/v1\/payments\/catalog"/);
  assert.match(formatDoc, /"checkoutEndpoint": "\/api\/v1\/payments\/checkout"/);
  assert.match(formatDoc, /"freeQuota": 10/);
  assert.match(formatDoc, /PLATFORM_SHOTS_COMBINED_NOT_SUPPORTED/);

  // Ensure zero internal system prompts, visual anchor formulas, promptHints, or anti-AI cliché blacklists leak
  const forbiddenPatterns = [
    /apps\/server\/src\/prompts/i,
    /step-printed motion/i,
    /painterly cel animation/i,
    /anamorphic IMAX framing/i,
    /sculpted studio rim light/i,
    /visual anchor formula/i,
    /SYSTEM_PROMPT/i,
    /反\s*AI\s*腔/,
    /黑名单/,
    /视觉锚点配方/,
  ];

  for (const pattern of forbiddenPatterns) {
    assert.doesNotMatch(
      combined,
      pattern,
      `Found forbidden internal prompt pattern ${pattern} in distributable skill docs`,
    );
  }
});

test('uploadAssetFile infers role by asset kind and auto-fetches revision in a single GET', async () => {
  assert.equal(inferDefaultAssetRole('character'), 'front');
  assert.equal(inferDefaultAssetRole('sfx'), 'audio');
  assert.equal(inferDefaultAssetRole('scene'), 'primary');
  assert.equal(inferDefaultAssetRole('prop'), 'primary');

  const tempDir = await mkdtemp(join(tmpdir(), 'makucut-asset-upload-'));
  const pngPath = join(tempDir, 'char.png');
  await writeFile(pngPath, TINY_PNG_BYTES);

  try {
    const calls = [];
    const client = createMakucutClient({
      baseUrl: 'http://127.0.0.1:5206',
      token: 'mc_dlg_assetAutoTest01',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        if (init.method === 'GET') {
          return jsonResponse({
            work: {
              id: 'wrk_01JFK8X2M9Q4R7T2',
              revision: 7,
              assets: [
                { id: 'ast_CHAR0001', kind: 'character' },
                { id: 'ast_SFX00001', kind: 'sfx' },
              ],
            },
          });
        }
        return jsonResponse({ revision: 8, asset: { id: 'ast_CHAR0001' } });
      },
    });

    const res = await client.uploadAssetFile('wrk_01JFK8X2M9Q4R7T2', 'ast_CHAR0001', pngPath);
    assert.equal(res.revision, 8);
    assert.equal(calls.length, 2, 'expected 1 GET work + 1 POST upload');
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[1].init.method, 'POST');
    assert.equal(calls[1].init.headers.get('if-match'), '"7"');
    const fd = calls[1].init.body;
    assert.equal(fd.get('role'), 'front');
    assert.equal(fd.get('revision'), '7');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('uploadAudioFile auto-fetches revision when omitted and exportVideoPack hits export endpoint', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'makucut-audio-upload-'));
  const wavPath = join(tempDir, 'voice.wav');
  await writeFile(wavPath, Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'binary'));

  try {
    const calls = [];
    const client = createMakucutClient({
      baseUrl: 'http://127.0.0.1:5206',
      token: 'mc_dlg_audioAutoTest01',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        if (init.method === 'GET') {
          return jsonResponse({ work: { id: 'wrk_01JFK8X2M9Q4R7T2', revision: 11 } });
        }
        if (url.endsWith('/export/video-pack')) {
          return jsonResponse({ job: { id: 'job_EXPORT001', status: 'queued' }, replayed: false }, 202);
        }
        return jsonResponse({ revision: 12 });
      },
    });

    await client.uploadAudioFile('wrk_01JFK8X2M9Q4R7T2', wavPath, { kind: 'voice' });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].init.headers.get('if-match'), '"11"');
    assert.equal(calls[1].init.body.get('revision'), '11');

    const exp = await client.exportVideoPack('wrk_01JFK8X2M9Q4R7T2', 12);
    assert.equal(exp.job.id, 'job_EXPORT001');
    assert.equal(calls[2].url, 'http://127.0.0.1:5206/api/v1/works/wrk_01JFK8X2M9Q4R7T2/export/video-pack');
    assert.equal(calls[2].init.headers.get('if-match'), '"12"');
    assert.ok(calls[2].init.headers.get('idempotency-key'));
    await client.workflows['generate-music']({
      workId: 'wrk_test', revision: 12, payload: { filePath: wavPath, kind: 'song' },
    });
    assert.equal(calls.length, 4);
    assert.equal(calls[3].init.body.get('kind'), 'voice');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('CLI supports --help, update-sharing shortcut flags, and --quiet / --select options', async () => {
  const cliPath = join(SKILL_ROOT, 'scripts', 'makucut.mjs');
  const { stdout } = await execFileAsync(process.execPath, [cliPath, '--help']);
  assert.match(stdout, /export-video-pack/);
  for (const term of ['--kind voice', 'mvOutline', 'motionType', '--slot endFrame', 'musicStylePrompt']) {
    assert.ok(stdout.includes(term), term);
  }
  assert.match(stdout, /--visibility/);
  assert.match(stdout, /--quiet/);
  assert.match(stdout, /--select/);
  assert.match(stdout, /asr-quota/);
  assert.match(stdout, /payments-catalog/);
  assert.match(stdout, /create-checkout/);
  assert.match(stdout, /storyboard_only\|frames_only/);
});

test('CLI asr-quota, payments-catalog and create-checkout hit the expected endpoints', async () => {
  /** @type {Array<{ method?: string, url?: string, headers: Record<string, unknown>, body: any }>} */
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    calls.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: rawBody ? JSON.parse(rawBody) : null,
    });

    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET' && req.url === '/api/v1/billing/asr-quota') {
      res.writeHead(200);
      res.end(
        JSON.stringify({
          freeQuota: 10,
          freeUsed: 3,
          freeRemaining: 7,
          paidRemaining: 0,
          totalRemaining: 7,
          updatedAt: '2026-12-06T00:00:00.000Z',
        }),
      );
      return;
    }
    if (req.method === 'GET' && req.url === '/api/v1/payments/catalog') {
      res.writeHead(200);
      res.end(
        JSON.stringify({
          enabled: true,
          skus: [{ id: 'pack_990', label: 'US$9.90', credits: 120, amountCents: 990, currency: 'USD' }],
        }),
      );
      return;
    }
    if (req.method === 'POST' && req.url === '/api/v1/payments/checkout') {
      res.writeHead(201);
      res.end(
        JSON.stringify({
          orderId: 'ord_01JFKCLICHECKOUT01',
          checkoutUrl: 'https://checkout.creem.io/session/cli-test',
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const cliPath = join(SKILL_ROOT, 'scripts', 'makucut.mjs');
  const env = {
    ...process.env, XDG_CONFIG_HOME: configHome,
    MAKUCUT_BASE_URL: `http://127.0.0.1:${port}`,
    MAKUCUT_TOKEN: 'mc_dlg_cliHarness01',
  };
  delete env.MAKUCUT_BASIC_AUTH;

  try {
    const quotaRun = await execFileAsync(process.execPath, [cliPath, 'asr-quota'], { env });
    const quota = JSON.parse(quotaRun.stdout);
    assert.equal(quota.totalRemaining, 7);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].headers.authorization, 'Bearer mc_dlg_cliHarness01');

    const catalogRun = await execFileAsync(process.execPath, [cliPath, 'payments-catalog'], { env });
    const catalog = JSON.parse(catalogRun.stdout);
    assert.equal(catalog.skus[0].id, 'pack_990');
    assert.equal(calls[1].method, 'GET');

    const checkoutRun = await execFileAsync(
      process.execPath,
      [cliPath, 'create-checkout', '--sku', 'pack_990'],
      { env },
    );
    const checkout = JSON.parse(checkoutRun.stdout);
    assert.equal(checkout.orderId, 'ord_01JFKCLICHECKOUT01');
    assert.equal(checkout.checkoutUrl, 'https://checkout.creem.io/session/cli-test');
    assert.equal(calls[2].method, 'POST');
    assert.equal(calls[2].headers.origin, `http://127.0.0.1:${port}`);
    assert.ok(calls[2].headers['idempotency-key']);
    assert.deepEqual(calls[2].body, { sku: 'pack_990', returnUrl: '/me' });
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }
});

async function withWorkflowServer(handle, run) {
  const server = createServer(async (req, res) => {
    try {
      let body = '';
      for await (const chunk of req) body += chunk.toString();
      const payload = body ? JSON.parse(body) : {};
      const response = await handle(req, payload);
      res.writeHead(response.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(response.body));
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: error.message } }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(createMakucutClient({ baseUrl, token: 'mc_dlg_fake_workflows' }), baseUrl);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

const WORKFLOW_WORK = {
  revision: 2,
  title: 'Example',
  outline: { hook: 'Original hook' },
  assets: [{ id: 'ast_test', kind: 'character', files: [] }],
  units: [{ id: 'uni_test', shots: [{ id: 'sht_test', referenceFrame: { startFrame: null, endFrame: null } }] }],
};
function mockFrameQuote(body, work) {
  const { unitId, revision, scope, frameRole, shotIds } = body.frameScope;
  const targets = work.units.find(u => u.id === unitId).shots.filter(s => shotIds.includes(s.id))
    .map(s => {
      const digest = s.compositionSketches?.[frameRole + 'Frame']?.sha256;
      return digest ? [s.id, s.inputHash, false, digest] : [s.id, s.inputHash, false];
    });
  const frameScopeHash = createHash('sha256').update(JSON.stringify({
    frameRole, revision, scope, targets, unitId, workId: body.workId,
  })).digest('hex');
  return { body: { quote: { capability: 'shot_frame', mode: 'platform', count: body.count,
    quoteId: 'qte_mock', signature: 'fake-signature', frameScopeHash, finalCredits: body.count * 4,
    expiresAt: '2099-01-01T00:00:00Z' } } };
}

const WORKFLOW_PATH = '/api/v1/works/wrk_test';

test('raw song CLI requires boolean consent and never resubmits after failure', async (t) => {
  const posts = [];
  let uploads = 0;
  let failure;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    if (req.url === WORKFLOW_PATH + '/audio/upload') {
      uploads++;
      assert.match(body, /name="kind"\r\n\r\nvoice/);
      res.end(JSON.stringify({ revision: 3 }));
      return;
    }
    assert.equal(req.url, WORKFLOW_PATH + '/audio/generate');
    assert.equal(req.method, 'POST');
    assert.ok(req.headers['idempotency-key']);
    posts.push(JSON.parse(body));
    if (failure === 'disconnect') return res.destroy();
    if (failure) {
      res.writeHead(504);
      res.end(JSON.stringify({ error: { code: 'UPSTREAM_TIMEOUT', message: 'Timeout' } }));
      return;
    }
    res.writeHead(202);
    res.end(JSON.stringify({ job: { id: 'job_fixture_song', status: 'queued' } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const run = async (command, payload, ...args) => {
    const result = await execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), command, '--work-id', 'wrk_test', '--revision', '2',
      '--output', 'json', '--json', JSON.stringify(payload), ...args,
    ], { env: { XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: 'http://127.0.0.1:' + server.address().port,
      MAKUCUT_TOKEN: 'mc_dlg_test' } }).catch(error => error);
    return JSON.parse(result.stdout);
  };
  const song = { kind: 'song', lyrics: 'Night', musicStylePrompt: 'Indie rock' };
  for (const confirmPlatform of [undefined, false, 'true', 1, null]) {
    const result = await run('generate-audio', { ...song, confirmPlatform });
    assert.equal(posts.length, 0);
    assert.equal(result.data.status, 'needs_platform_confirmation');
    assert.equal(result.job, null);
  }
  const paid = { ...song, billingMode: 'platform', quote: { quoteId: 'qte_fixture01', signature: 'fixture' } };
  await run('generate-audio', paid);
  await run('generate-audio', { ...song, billingMode: 'byok', confirmPlatform: true });
  await run('generate-audio', { ...paid, confirmPlatform: true }, '--execution-mode', 'local-worker');
  assert.equal(posts.length, 0);
  const confirmed = { ...paid, confirmPlatform: true };
  assert.equal((await run('generate-audio', confirmed)).job.status, 'queued');
  assert.deepEqual(posts, [{ ...paid, revision: 2 }]);
  for (const mode of ['timeout', 'disconnect']) {
    failure = mode;
    const before = posts.length;
    const result = await run('generate-audio', confirmed);
    assert.equal(result.ok, false);
    assert.equal(result.error.retryPolicy, 'none');
    assert.equal(posts.length, before + 1);
    assert.deepEqual(posts.at(-1), { ...paid, revision: 2 });
  }
  failure = undefined;
  const file = join(configHome, 'sample.wav');
  await writeFile(file, 'RIFF....WAVEfmt ');
  assert.equal((await run('upload-audio', {}, '--kind', 'voice', '--file', file)).ok, true);
  assert.equal((await run('generate-music', { kind: 'song' }, '--file', file)).ok, true);
  assert.equal(uploads, 2);
  assert.equal(posts.length, 3);
  for (const kind of ['voice', 'bgm']) await run('generate-audio', { kind });
  assert.deepEqual(posts.slice(3), [{ kind: 'voice', revision: 2 }, { kind: 'bgm', revision: 2 }]);
});

test('MV song needs confirmation and submits once with lyrics separate from style', async () => {
  const posts = [];
  await withWorkflowServer((req, payload) => {
    posts.push([req.url, payload]);
    return { status: 202, body: { job: { id: 'job_song', status: 'queued' } } };
  }, async ({ workflows }, baseUrl) => {
    const payload = { kind: 'song', lyrics: 'Night', musicStylePrompt: 'Indie rock' };
    const input = { workId: 'wrk_test', revision: 2, executionMode: 'platform', payload };
    assert.equal((await workflows['generate-music'](input)).status, 'needs_platform_confirmation');
    assert.equal(posts.length, 0);
    await execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), 'generate-music', '--work-id', 'wrk_test',
      '--revision', '2', '--execution-mode', 'platform', '--no-wait',
      '--json', JSON.stringify({ ...payload, confirmPlatform: true }),
    ], { env: { ...process.env, XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: baseUrl,
      MAKUCUT_TOKEN: 'mc_dlg_test', MAKUCUT_BASIC_AUTH: '' } });
    assert.deepEqual(posts, [[WORKFLOW_PATH + '/audio/generate', { ...payload, revision: 2, billingMode: 'platform' }]]);
  });
});

test('all eight workflows use their platform or delivery endpoints', async () => {
  const expected = [
    ['/api/v1/ideas/generate', { prompt: 'pitch', billingMode: 'platform' }],
    [`${WORKFLOW_PATH}/outline/refine`, { revision: 2, instruction: 'refine' }],
    [`${WORKFLOW_PATH}/assets/generate-batch`, { billingMode: 'platform' }],
    [`${WORKFLOW_PATH}/subtitles/generate`, { source: 'voice' }],
    [`${WORKFLOW_PATH}/audio/generate`, { kind: 'bgm' }],
    [`${WORKFLOW_PATH}/units/uni_test/shots/generate`, { mode: 'storyboard_only' }],
    [`${WORKFLOW_PATH}/units/uni_test/shots/generate`, { mode: 'frames_only', frameRole: 'start' }],
    [`${WORKFLOW_PATH}/export/video-pack`, { revision: 2 }],
  ];
  const posts = [];
  await withWorkflowServer((req, payload) => {
    if (req.method === 'GET' && req.url === WORKFLOW_PATH) return { body: { work: WORKFLOW_WORK } };
    if (req.method === 'GET' && req.url.startsWith('/api/v1/jobs/')) {
      return { body: { job: { status: 'succeeded', id: req.url.split('/').at(-1) } } };
    }
    if (req.url === '/api/v1/billing/quote') return mockFrameQuote(payload, WORKFLOW_WORK);
    const [path, fields] = expected[posts.length];
    assert.equal(req.url, path);
    assert.ok(req.headers['idempotency-key']);
    for (const [key, value] of Object.entries(fields)) assert.equal(payload[key], value);
    posts.push(req.url);
    if (posts.length <= 2) return { body: { billing: { chargedCredits: 1 } } };
    return { status: 202, body: { job: { id: `job_${posts.length}`, status: 'queued', billing: { reservedCredits: 4 } } } };
  }, async (client, baseUrl) => {
    const input = { workId: 'wrk_test', executionMode: 'platform', confirmPlatform: true };
    const workflows = client.workflows;
    assert.equal((await workflows['generate-ideas']({ ...input, payload: { prompt: 'pitch', genre: 'other' } })).platformCreditsEstimated, 1);
    await workflows['generate-outline']({ ...input, payload: { instruction: 'refine' } });
    assert.equal((await workflows['build-assets'](input)).platformCreditsEstimated, 4);
    await workflows['generate-subtitles']({ ...input, payload: { source: 'voice' } });
    await workflows['generate-music'](input);
    await workflows['split-shots']({ ...input, unitId: 'uni_test' });
    const frames = { ...input, unitId: 'uni_test', revision: 2 };
    const preview = await workflows['render-shot-frames']({ ...frames, confirmPlatform: false, payload: { frameRole: 'start' } });
    await workflows['render-shot-frames']({ ...frames, payload: { frameRole: 'start', quote: preview.quote } });
    const delivery = await workflows['deliver-work'](input);
    assert.equal(delivery.executionMode, 'direct');
    assert.equal(delivery.platformCreditsEstimated, 0);
    assert.equal(delivery.downloadUrl, `${baseUrl}${WORKFLOW_PATH}/export/video-pack/job_8/download`);
    assert.equal(delivery.studioUrl, `${baseUrl}/studio/works/wrk_test`);
    assert.equal(delivery.previewUrl, `${baseUrl}/studio/works/wrk_test/preview?scope=full`);
  });
  assert.equal(posts.length, expected.length);
});

test('auto routes member jobs and basic text locally, stops on reconciliation and honors the membership gate', async () => {
  let status = 'active';
  const requests = [];
  await withWorkflowServer((req, payload) => {
    requests.push(req.url);
    if (req.url === '/api/v1/membership/me') return { body: {
      localWorkerAccess: { eligible: status === 'active' },
      membership: { plan: 'creator', isMember: status === 'active', status, entitlements: { workerConcurrency: 1 } },
      features: { localWorkerEnabled: true },
    } };
    if (req.url === '/api/v1/agent/manifest') return { body: { contractVersion: 1 } };
    if (req.url === WORKFLOW_PATH && req.method === 'GET') return { body: { work: WORKFLOW_WORK } };
    if (req.url === WORKFLOW_PATH && req.method === 'PATCH') {
      assert.deepEqual(payload.outline, { hook: 'New hook' });
      assert.equal(req.headers['if-match'], '"2"');
      return { body: { revision: 3 } };
    }
    if (req.url === `${WORKFLOW_PATH}/local-worker-jobs`) {
      assert.deepEqual(payload, { type: 'shot_first_frame', payload: { unitId: 'uni_test', shotId: 'sht_test' } });
      assert.ok(req.headers['idempotency-key']);
      return { status: 201, body: { job: { id: 'wjb_test', status: 'queued' } } };
    }
    if (req.url === `${WORKFLOW_PATH}/local-worker-jobs/wjb_test`) {
      return { body: { job: { id: 'wjb_test', status: 'pending_reconcile' } } };
    }
    if (req.url === '/api/v1/ideas/generate') return { body: { billing: { chargedCredits: 1 } } };
    throw new Error(`unexpected request: ${req.method} ${req.url}`);
  }, async (client) => {
    const workflows = client.workflows;
    const input = { workId: 'wrk_test', payload: { instruction: 'Simplify' } };
    const prompt = await workflows['generate-outline'](input);
    assert.equal(prompt.promptTier, 'basic');
    assert.equal(prompt.status, 'needs_local_text');
    assert.match(prompt.basicPrompt, /Original hook/);
    assert.equal(prompt.platformCreditsEstimated, 0);
    assert.equal(prompt.revision, 2);
    const edited = await workflows['generate-outline']({ ...input, revision: prompt.revision, localResult: { outline: { hook: 'New hook' } } });
    assert.equal(edited.revision, 3);
    const frames = await workflows['render-shot-frames'](input);
    assert.equal(frames.jobs[0].needsReconcile, true);
    assert.equal(requests.filter((path) => path === `${WORKFLOW_PATH}/local-worker-jobs`).length, 1);
    status = 'expired';
    await assert.rejects(workflows['generate-outline']({ ...input, executionMode: 'local-worker' }), /active membership/);
    const manual = await workflows['generate-ideas']({ payload: { prompt: 'pitch' } });
    assert.equal(manual.status, 'needs_manual_text');
    assert.equal(manual.platformCreditsEstimated, 0);
    for (const command of ['generate-music', 'build-assets']) {
      await assert.rejects(workflows[command](input), /active membership/);
    }
    const confirm = await workflows['generate-ideas']({ executionMode: 'platform', payload: { prompt: 'pitch' } });
    assert.equal(confirm.status, 'needs_platform_confirmation');
    assert.equal(requests.filter(path => path.includes('/billing/') || path.endsWith('/generate')).length, 0);
    await assert.rejects(workflows['generate-outline']({ ...input, revision: 1, localResult: { outline: { hook: 'stale' } } }), /REVISION_CONFLICT/);
    const returned = await workflows['generate-outline']({ ...input, revision: 2, localResult: { outline: { hook: 'New hook' } } });
    assert.equal(returned.platformCreditsEstimated, 0);
  });
});

test('missing Worker access allows manual text only and video ASR requires explicit confirmation', async () => {
  const posts = [];
  await withWorkflowServer((req, payload) => {
    if (req.url === '/api/v1/membership/me') return { body: {
      membership: { plan: 'creator', isMember: true, status: 'active', entitlements: { workerConcurrency: 1 } },
      features: { localWorkerEnabled: true },
    } };
    if (req.url === '/api/v1/agent/manifest') return { body: {} };
    posts.push([req.url, payload]);
    return { status: 202, body: { job: { id: 'job_video', status: 'queued' } } };
  }, async ({ workflows }, baseUrl) => {
    const input = { workId: 'wrk_test', revision: 2, poll: false };
    assert.equal((await workflows['generate-ideas']({ payload: { prompt: 'rain' } })).status, 'needs_manual_text');
    await assert.rejects(workflows['generate-music'](input), /active membership/);
    await assert.rejects(workflows['build-assets']({ ...input, executionMode: 'local-worker' }), /active membership/);
    const payload = { source: 'video', video: { unitId: 'uni_test', shotId: 'sht_test' } };
    const asr = workflows['generate-subtitles'];
    await assert.rejects(asr({ ...input, payload }), /active membership/);
    const platform = { ...input, executionMode: 'platform', payload };
    const videoUnconfirmed = await asr(platform);
    assert.equal(videoUnconfirmed.status, 'needs_platform_confirmation');
    assert.equal(videoUnconfirmed.platformCreditsEstimated, null);
    assert.equal(videoUnconfirmed.message, undefined);
    const voiceUnconfirmed = await asr({
      ...input,
      executionMode: 'platform',
      payload: { source: 'voice', language: 'zh' },
    });
    assert.equal(voiceUnconfirmed.status, 'needs_platform_confirmation');
    assert.equal(voiceUnconfirmed.command, 'generate-subtitles');
    assert.equal(voiceUnconfirmed.requiredConfirm, 'confirmPlatform: true');
    assert.equal(voiceUnconfirmed.platformCreditsEstimated, 0);
    assert.match(voiceUnconfirmed.message, /本次转写不扣平台积分，将消耗 1 次累计 ASR 额度/);
    assert.match(voiceUnconfirmed.message, /confirmPlatform: true/);
    assert.equal(posts.length, 0);
    await execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), 'generate-subtitles', '--work-id', 'wrk_test',
      '--revision', '2', '--execution-mode', 'platform', '--no-wait',
      '--json', JSON.stringify({ ...payload, confirmPlatform: true }),
    ], { env: { ...process.env, XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: baseUrl,
      MAKUCUT_TOKEN: 'mc_dlg_test', MAKUCUT_BASIC_AUTH: '' } });
    assert.deepEqual(posts, [[WORKFLOW_PATH + '/subtitles/generate', { ...payload, revision: 2, billingMode: 'platform' }]]);
  });
});

test('local failures never submit, reserve or charge on the platform, and repeat requests retain their key', async () => {
  const calls = { platform: 0, reserve: 0, charge: 0 };
  const keys = new Map();
  await withWorkflowServer((req) => {
    if (req.url === '/api/v1/membership/me') return { body: {
      membership: { userId: 'member', plan: 'creator', isMember: true, status: 'active', entitlements: { workerConcurrency: 1 } },
      localWorkerAccess: { eligible: true },
      features: { localWorkerEnabled: true, localWorkerMusicEnabled: true },
    } };
    if (req.url === '/api/v1/agent/manifest') return { body: {} };
    if (req.url === WORKFLOW_PATH) return { body: { work: WORKFLOW_WORK } };
    if (req.url === WORKFLOW_PATH + '/local-worker-jobs') {
      const key = req.headers['idempotency-key'];
      keys.set(key, (keys.get(key) ?? 0) + 1);
      return { status: 409, body: { error: { code: 'REVISION_CONFLICT', message: 'Keep the result' } } };
    }
    if (req.url.includes('reserve')) calls.reserve++;
    else if (req.url.includes('charge')) calls.charge++;
    else calls.platform++;
    return { status: 500, body: {} };
  }, async ({ workflows }) => {
    await assert.rejects(workflows['generate-music']({
      workId: 'wrk_test', executionMode: 'local-worker', revision: 2, payload: { kind: 'song' },
    }), /upload-audio --kind voice/);
    assert.equal(keys.size, 0);
    for (const command of ['build-assets', 'generate-music']) {
      for (let i = 0; i < 2; i++) await assert.rejects(
        workflows[command]({ workId: 'wrk_test', executionMode: 'local-worker', revision: 2 }),
        error => error.code === 'REVISION_CONFLICT',
      );
    }
    const prompt = await workflows['generate-outline']({ workId: 'wrk_test', executionMode: 'local-worker' });
    assert.equal(prompt.subject, 'member');
    assert.equal(prompt.platformCreditsEstimated, 0);
    assert.deepEqual([...keys.values()], [2, 2]);
    assert.deepEqual(calls, { platform: 0, reserve: 0, charge: 0 });
  });
});

test('rejects embedded media and unavailable creative-engine mode, and redacts API error details', async () => {
  const secret = 'private-stage-password';
  const token = 'mc_dlg_test_workflow_secret';
  let requests = 0;
  const client = createMakucutClient({
    token, basicAuth: `test@example.com:${secret}`,
    fetchImpl: async () => {
      requests++;
      return jsonResponse({ error: {
        code: 'BAD_REQUEST',
        message: `Bad upload ${secret} ${token}`,
        details: { apiKey: 'sk-fake-provider-key', note: `Bearer ${token}` },
      } }, 400);
    },
  });
  await assert.rejects(client.workflows['build-assets']({ workId: 'wrk_test', payload: { assets: [{ base64: 'AA==' }] } }), /filePath/);
  await assert.rejects(client.workflows['generate-ideas']({ creativeEngineMode: 'platform_engine' }), /not available/);
  assert.equal(requests, 0);
  await assert.rejects(client.generateIdeas({}), (error) => {
    const data = JSON.stringify({ message: error.message, context: error.context });
    for (const value of [secret, token, 'sk-fake-provider-key']) assert.equal(data.includes(value), false);
    assert.equal(error.code, 'BAD_REQUEST');
    return true;
  });
});

test('CLI JSON provides structured output for state, manifest, failures and job outcomes', async (t) => {
  const token = 'mc_dlg_for_cli_test_only';
  const workId = 'wrk_cli00000001';
  const jobId = 'job_cli00000001';
  const server = createServer((req, res) => {
    let body;
    let status = 200;
    if (req.url.endsWith('/agent-state')) {
      body = { workId, revision: 13, readiness: 'blocked' };
    } else if (req.url.includes('/reference-prompts?')) {
      assert.equal(req.method, 'GET');
      assert.match(req.url, /stage=firstFrame&unitId=uni_1&shotId=sht_1/);
      body = { workId, revision: 13, workType: 'mv', stage: 'firstFrame', supported: true, reason: null, advancedAllowed: false, targets: [] };
    } else if (req.url.endsWith('/preview-manifest')) {
      body = { workId, revision: 13, playable: false };
    } else if (req.url.endsWith('/jobs/' + jobId)) {
      body = { job: { id: jobId, workId, status: 'pending_reconcile', sourceRevision: 13 } };
    } else {
      const code = req.url.endsWith('/me') ? 'UNAUTHORIZED' : req.url.endsWith('/billing/quote') ? 'RATE_LIMITED' : 'REVISION_CONFLICT';
      status = { UNAUTHORIZED: 401, RATE_LIMITED: 429, REVISION_CONFLICT: 409 }[code];
      body = {
        error: { code, message: `Server error ${token} https://example.invalid/signed?key=secret`,
          currentRevision: 13, retryAfterSec: 2 },
        operation: { ok: false, fieldPath: 'outline.fountain' },
      };
    }
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const close = () => new Promise((resolve) => server.close(resolve));
  t.after(() => { if (server.listening) return close(); });
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const dir = await mkdtemp(join(tmpdir(), 'makucut-output-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const run = async (...args) => {
    const result = await execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), ...args, '--config', join(dir, 'connection.env'), '--output', 'json',
      '--base-url', baseUrl,
    ], { env: { ...process.env, MAKUCUT_TOKEN: token, MAKUCUT_BASIC_AUTH: '' } }).catch((error) => error);
    assert.doesNotMatch(result.stdout, /mc_dlg_for_cli_test_only|example.invalid|signed\?key/);
    assert.equal(result.stderr, '');
    return { json: JSON.parse(result.stdout), status: result.code ?? 0 };
  };
  const refPrompts = await run('reference-prompts', '--work-id', workId, '--stage', 'firstFrame', '--unit-id', 'uni_1', '--shot-id', 'sht_1');
  assert.equal(refPrompts.json.ok, true);
  assert.equal(refPrompts.json.data.stage, 'firstFrame');
  const state = await run('state', '--work-id', workId, '--select', 'readiness');
  assert.equal(state.json.ok, true);
  assert.equal(state.json.data, 'blocked');
  assert.equal(state.json.revision, 13);
  assert.equal((await run('preview-manifest', '--work-id', workId)).json.data.playable, false);
  for (const [cmd, args, status, retryPolicy] of [
    ['whoami', [], 401, 'none'],
    ['quote', ['--json', '{}'], 429, 'idempotent_retry'],
    ['patch-work', ['--work-id', workId, '--revision', '1', '--json', '{}'], 409, 'read_merge_retry'],
  ]) {
    const failed = await run(cmd, ...args);
    assert.equal(failed.json.ok, false);
    assert.equal(failed.json.error.httpStatus, status);
    assert.equal(failed.json.error.retryPolicy, retryPolicy);
    assert.equal(failed.json.error.fieldPath, 'outline.fountain');
    assert.equal(failed.status, 1);
  }
  const pending = await run('wait-job', '--job-id', jobId);
  assert.equal(pending.json.needsReconcile, true);
  assert.equal(pending.json.error.retryPolicy, 'manual_reconcile');
  assert.equal(pending.status, 2);
  await close();
  const network = await run('state', '--work-id', workId);
  assert.equal(network.json.error.code, 'NETWORK_ERROR');
});

test('CLI whoami mirrors data.authenticated at top level while keeping ok as command status', async (t) => {
  let payload = { authenticated: true, status: 'connected', user: { id: 'usr_1' } };
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const close = () => new Promise((resolve) => server.close(resolve));
  t.after(() => { if (server.listening) return close(); });
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const dir = await mkdtemp(join(tmpdir(), 'makucut-whoami-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const runWhoami = async () => {
    const result = await execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), 'whoami', '--config', join(dir, 'connection.env'),
      '--output', 'json', '--base-url', baseUrl,
    ], { env: { ...process.env, MAKUCUT_TOKEN: 'mc_dlg_for_whoami_test', MAKUCUT_BASIC_AUTH: '' } });
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };

  const authed = await runWhoami();
  assert.equal(authed.ok, true);
  assert.equal(authed.authenticated, true);
  assert.equal(authed.data.authenticated, true);
  assert.equal(authed.data.user.id, 'usr_1');

  payload = { authenticated: false, status: 'anonymous', user: null };
  const anon = await runWhoami();
  assert.equal(anon.ok, true);
  assert.equal(anon.authenticated, false);
  assert.equal(anon.data.authenticated, false);
  assert.equal(anon.data.user, null);
});

test('MV CLI completes an empty table and only applies an explicitly reviewed digest', async () => {
  const calls = [];
  const document = { scope: 'shots', workId: 'wrk_test', expectedRevision: 7, data: { shots: [], deleteIds: [] } };
  await withWorkflowServer((req, payload) => {
    calls.push([req.method, req.url, payload, req.headers['idempotency-key']]);
    return { body: req.method === 'GET' ? { document } : { ok: true } };
  }, async (_, baseUrl) => {
    const run = (...args) => execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), ...args, '--work-id', 'wrk_test',
    ], { env: { ...process.env, XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: baseUrl,
      MAKUCUT_TOKEN: 'mc_dlg_test', MAKUCUT_BASIC_AUTH: '' } });
    const rows = [{ order: 0, visualNotes: '静态：窗前人物' }];
    await run('complete-shots', '--unit-id', 'uni_test', '--json', JSON.stringify(rows));
    const candidate = { ...document, data: { ...document.data, shots: rows } };
    await run('preflight-table', '--json', JSON.stringify(candidate));
    await assert.rejects(run('apply-table', '--json', JSON.stringify(candidate)));
    await run('apply-table', '--json', JSON.stringify({ document: candidate, confirmed: true,
      confirmedDeleteIds: [], changeDigest: 'a'.repeat(64) }), '--idempotency-key', 'review-001');
    await run('estimate-shots', '--unit-id', 'uni_test', '--json', '{"expectedRevision":7}');
    await run('mv-presets');
    assert.deepEqual(calls.map(c => c[1]), [
      WORKFLOW_PATH + '/tables/shots', WORKFLOW_PATH + '/shots/complete',
      WORKFLOW_PATH + '/tables/shots/preflight', WORKFLOW_PATH + '/tables/shots/apply',
      WORKFLOW_PATH + '/units/uni_test/shots/estimate', '/api/v1/presets?pipelineId=mv_song_v1&locale=zh-CN',
    ]);
    assert.equal(calls[1][2].selectedUnitId, 'uni_test');
    assert.equal(calls[1][2].document.expectedRevision, 7);
    assert.deepEqual(calls[1][2].document.data.shots[0].framePrompts, {});
    assert.deepEqual(calls[2][2], { document: candidate });
    assert.equal(calls[3][3], 'review-001');
  });
});

test('MV CLI imports an existing nine-unit table and applies only unit seven', async () => {
  const calls = [];
  const units = Array.from({ length: 9 }, (_, index) => ({
    id: 'u' + (index + 1), order: index, title: 'Unit ' + (index + 1),
  }));
  const original = { scope: 'units', workId: 'wrk_test', expectedRevision: 7, data: { units } };
  const digest = 'b'.repeat(64);
  await withWorkflowServer((req, payload) => {
    calls.push({ method: req.method, url: req.url, payload, idempotencyKey: req.headers['idempotency-key'] });
    if (req.method === 'GET') return { body: { document: original } };
    if (req.url.endsWith('/preflight')) {
      return { body: { check: { canApply: true, changeDigest: digest, impact: { unitIds: ['u7'] } } } };
    }
    return { body: { work: { revision: 8 }, appliedUnits: 1 } };
  }, async (_, baseUrl) => {
    const run = (...args) => execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'), ...args, '--work-id', 'wrk_test',
    ], { env: { ...process.env, XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: baseUrl,
      MAKUCUT_TOKEN: 'mc_dlg_test', MAKUCUT_BASIC_AUTH: '' } });
    const exported = JSON.parse((await run('export-table', '--scope', 'units', '--output', 'json')).stdout);
    const document = exported.data.document;
    assert.equal(document.data.units.length, 9);
    document.data.units[6].title = 'Only unit seven changes';
    const confirmed = { document, confirmed: true, confirmedDeleteIds: [], changeDigest: digest };
    const preflight = JSON.parse((await run('preflight-table', '--json', JSON.stringify(document), '--output', 'json')).stdout);
    assert.equal(preflight.data.check.impact.unitIds.join(), 'u7');
    await run('apply-table', '--json', JSON.stringify(confirmed), '--idempotency-key', 'unit-seven-001');
    assert.deepEqual(calls.map(call => [call.method, call.url]), [
      ['GET', WORKFLOW_PATH + '/tables/units'],
      ['POST', WORKFLOW_PATH + '/tables/units/preflight'],
      ['POST', WORKFLOW_PATH + '/tables/units/apply'],
    ]);
    assert.equal(calls[2].idempotencyKey, 'unit-seven-001');
    const sentUnits = calls[2].payload.document.data.units;
    assert.equal(sentUnits.filter(unit => unit.title === 'Only unit seven changes').length, 1);
    assert.equal(sentUnits.find(unit => unit.id === 'u7').title, 'Only unit seven changes');
    for (const unit of sentUnits.filter(unit => unit.id !== 'u7')) {
      assert.equal(unit.title, 'Unit ' + unit.id.slice(1));
    }
  });
});

test('MV CLI rejects duplicate JSON keys before any request and keeps independent keys', async () => {
  const cases = JSON.parse(await readFile(new URL('./mv-json-keys.json', import.meta.url), 'utf8'));
  const calls = [];
  await withWorkflowServer((req, body) => {
    calls.push(body);
    return { body: { ok: true } };
  }, async (_, baseUrl) => {
    const file = join(configHome, 'table.json');
    for (const { command, raw, accept } of cases) {
      await writeFile(file, raw);
      for (const input of [['--json', raw], ['--json-file', file]]) {
        const run = execFileAsync(process.execPath, [
          join(SKILL_ROOT, 'scripts/makucut.mjs'), command, '--work-id', 'wrk_test',
          '--unit-id', 'uni_test', '--idempotency-key', 'review-001', ...input,
        ], { env: { ...process.env, XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: baseUrl,
          MAKUCUT_TOKEN: 'mc_dlg_test', MAKUCUT_BASIC_AUTH: '' } });
        if (accept) {
          await run;
          assert.deepEqual(calls.splice(0), [{ document: JSON.parse(raw) }]);
        } else {
          await assert.rejects(run, { stderr: /Duplicate JSON key/ });
          assert.deepEqual(calls, []);
        }
      }
    }
  });
});

for (const executionMode of ['platform', 'local-worker']) {
  for (const entry of ['workflow', 'CLI']) {
    test(`frame selection is checked before any submission via ${entry} (${executionMode})`, async () => {
      const ids = ['sht_one', 'sht_two', 'sht_three'];
      const work = { revision: 2, units: [
        { id: 'uni_test', shots: ids.map(id => ({ id })) },
        { id: 'uni_other', shots: [{ id: 'sht_other' }] },
      ] };
      const writes = [];
      await withWorkflowServer((req, body) => {
        if (req.method === 'GET' && req.url === WORKFLOW_PATH) return { body: { work } };
        if (req.url === '/api/v1/membership/me') return { body: {
          membership: { plan: 'creator', isMember: true, status: 'active', entitlements: { workerConcurrency: 1 } },
          localWorkerAccess: { eligible: true }, features: { localWorkerEnabled: true },
        } };
        if (req.url === '/api/v1/agent/manifest') return { body: {} };
        if (req.url === '/api/v1/billing/quote') return mockFrameQuote(body, work);
        writes.push([req.url, body]);
        return { body: { job: { id: 'job_mock', status: 'succeeded' } } };
      }, async ({ workflows }, baseUrl) => {
        const run = async (selection, unitId = 'uni_test') => {
          const payload = { frameRole: 'start', confirmPlatform: true, ...selection };
          if (entry === 'workflow') return workflows['render-shot-frames']({
            executionMode, workId: 'wrk_test', unitId, revision: 2, payload,
          });
          return execFileAsync(process.execPath, [
            join(SKILL_ROOT, 'scripts/makucut.mjs'), 'render-shot-frames', '--work-id', 'wrk_test',
            '--unit-id', unitId, '--revision', '2', '--execution-mode', executionMode, '--json', JSON.stringify(payload),
          ], { env: { XDG_CONFIG_HOME: configHome, MAKUCUT_BASE_URL: baseUrl, MAKUCUT_TOKEN: 'mc_dlg_test' } });
        };
        for (const shotIds of [[], null, ids[0], {}, [''], [ids[0], 2], [ids[0], ids[0]],
          [ids[0], 'sht_missing'], [ids[0], 'sht_other']]) {
          await assert.rejects(run({ shotIds }), /shotIds/);
          assert.deepEqual(writes, []);
        }
        await assert.rejects(run({ shotId: ids[0] }), /shotIds/);
        await assert.rejects(run({ frameRole: '' }), /frameRole/);
        await assert.rejects(run({}, ''), /unitId|unit-id/);
        assert.deepEqual(writes, []);
        for (const selection of [{}, { scope: 'all' }, { shotIds: ids }, { shotIds: [ids[1]] }]) {
          const platform = executionMode === 'platform';
          if (platform) {
            const preview = await run({ ...selection, confirmPlatform: false });
            const { quote } = entry === 'CLI' ? JSON.parse(preview.stdout) : preview;
            assert.equal(quote.count, selection.shotIds?.length ?? 3);
            await run({ ...selection, quote });
          } else await run(selection);
          const endpoint = WORKFLOW_PATH + (platform ? '/units/uni_test/shots/generate' : '/local-worker-jobs');
          assert.ok(writes.every(([url]) => url === endpoint));
          assert.deepEqual(writes.flatMap(([, body]) => platform ? body.shotIds : [body.payload.shotId]),
            selection.shotIds ?? ids);
          writes.length = 0;
        }
      });
    });
  }
}

test('platform frame quotes bind only the selected composition sketch and reject stale quotes', async () => {
  const shot = { id: 'sht_rain0002', inputHash: 'b', compositionSketches: {
    startFrame: { mimeType: 'image/png', sha256: 'a'.repeat(64) },
    endFrame: { mimeType: 'image/jpeg', sha256: 'b'.repeat(64) },
  } };
  const unitId = 'uni_window03';
  const work = { revision: 7, units: [{ id: unitId, shots: [shot] }] };
  await withWorkflowServer((req, body) => {
    if (req.method === 'GET') return { body: { work } };
    assert.equal(req.url, '/api/v1/billing/quote');
    return mockFrameQuote(body, work);
  }, async ({ workflows }) => {
    const run = (frameRole, quote) => workflows['render-shot-frames']({
      workId: 'wrk_rain0003', unitId, revision: 7, executionMode: 'platform',
      confirmPlatform: Boolean(quote), payload: { shotIds: [shot.id], frameRole, quote },
    });
    const start = await run('start');
    assert.equal(start.finalCredits, 4);
    const end = await run('end');
    shot.compositionSketches.startFrame.sha256 = 'c'.repeat(64);
    await assert.rejects(run('start', start.quote), /QUOTE_INVALID/);
    assert.equal((await run('end')).quote.frameScopeHash, end.quote.frameScopeHash);
    delete shot.compositionSketches.startFrame;
    assert.equal((await run('start')).count, 1);
  });
});

test('platform frames require a live, scoped confirmation and never retry conflicts', async () => {
  const work = { revision: 7, units: [{ id: 'uni_window03', shots: [
    { id: 'sht_rain0001', inputHash: 'a' }, { id: 'sht_rain0002', inputHash: 'b' },
  ] }] };
  const frameScope = { revision: 7, unitId: 'uni_window03', scope: 'missing', shotIds: ['sht_rain0002'], frameRole: 'end' };
  const workId = 'wrk_rain0003';
  const calls = [];
  let failure;
  await withWorkflowServer((req, body) => {
    calls.push([req.method, req.url, body, req.headers['idempotency-key']]);
    if (req.method === 'GET') return { body: { work } };
    if (req.url === '/api/v1/billing/quote') return mockFrameQuote(body, work);
    if (failure) return { status: failure === 'QUOTE_INVALID' ? 400 : 409, body: { error: { code: failure, message: failure } } };
    return { body: { job: { id: 'job_mock', status: 'succeeded' } } };
  }, async ({ workflows }) => {
    const run = payload => workflows['render-shot-frames']({ workId, unitId: frameScope.unitId, revision: 7,
      executionMode: 'platform', payload: { shotIds: frameScope.shotIds, frameRole: 'end', ...payload } });
    const preview = await run({});
    assert.equal(preview.finalCredits, 4);
    assert.deepEqual(calls.at(-1)[2], { workId, frameScope, capability: 'shot_frame', mode: 'platform', count: 1 });
    const { quote } = preview;
    calls.length = 0;
    const confirmed = { quote, confirmPlatform: true };
    for (const patch of [{ shotIds: ['sht_rain0001'] }, { frameRole: 'start' }, { quote: undefined },
      { quote: { ...quote, signature: '' } }, { quote: { ...quote, frameScopeHash: undefined } },
      { quote: { ...quote, expiresAt: '2001-01-01T00:00:00Z' } }]) {
      await assert.rejects(run({ ...confirmed, ...patch }), /QUOTE_INVALID/);
    }
    work.units[0].shots[1].referenceFrame = { endFrame: { fileId: 'cached' } };
    assert.equal((await run({})).count, 0);
    delete work.units[0].shots[1].referenceFrame;
    assert.equal(calls.filter(c => c[0] === 'POST').length, 0);
    for (failure of ['QUOTE_INVALID', 'REVISION_CONFLICT', 'IDEMPOTENCY_CONFLICT']) {
      calls.length = 0;
      await assert.rejects(run(confirmed), { code: failure });
      assert.equal(calls.filter(c => c[0] === 'POST').length, 1);
      if (failure === 'REVISION_CONFLICT') assert.equal(calls.at(-1)[0], 'GET');
    }
  });
});

test('local-worker generate-subtitles distinguishes video vs preserveScriptText rejections without posting', async () => {
  const posts = [];
  const client = createMakucutClient({
    baseUrl: 'http://127.0.0.1:1',
    token: 'mc_dlg_subtitles_reject_test',
    fetchImpl: async (url, init) => {
      if ((init?.method ?? 'GET') !== 'GET') posts.push(String(url));
      if (String(url).includes('/membership') || String(url).endsWith('/api/v1/me')) {
        return Response.json({
          authenticated: true,
          user: { id: 'usr_1' },
          membership: { isMember: true, status: 'active', plan: 'creator', entitlements: { workerConcurrency: 1 } },
          localWorkerAccess: { eligible: true },
          features: { localWorkerEnabled: true },
        });
      }
      if (String(url).endsWith('/api/v1/agent/manifest')) {
        return Response.json({ version: '1', limits: { audioMaxBytes: 20 * 1024 * 1024 } });
      }
      return Response.json({ work: { id: 'wrk_1', revision: 1, audioMaster: { voice: {}, subtitles: { scriptText: '', cues: [] } } } });
    },
  });
  await assert.rejects(
    client.workflows['generate-subtitles']({ workId: 'wrk_1', executionMode: 'local-worker', payload: { source: 'video' } }),
    /Video subtitle transcription requires explicit platform execution/,
  );
  await assert.rejects(
    client.workflows['generate-subtitles']({ workId: 'wrk_1', executionMode: 'local-worker', payload: { source: 'voice', preserveScriptText: true } }),
    /cannot preserve finalized scriptText[\s\S]*export-srt \+ preflight-srt/,
  );
  assert.equal(posts.length, 0);
});

test('local-worker generate-subtitles checks manifest ASR byte/duration limits before dispatch and keeps old-site compat', async () => {
  const MAX_BYTES = 7864224;
  const MAX_MS = 300000;
  async function runCase({ limits, byteSize, durationMs }) {
    const posts = [];
    const client = createMakucutClient({
      baseUrl: 'http://127.0.0.1:1',
      token: 'mc_dlg_asr_limit_test_0001',
      fetchImpl: async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method !== 'GET') {
          posts.push([method, String(url)]);
          return Response.json({ job: { id: 'wjb_1', status: 'queued' } }, { status: 201 });
        }
        if (String(url).includes('/membership')) {
          return Response.json({
            membership: { isMember: true, status: 'active', plan: 'creator', entitlements: { workerConcurrency: 1 } },
            localWorkerAccess: { eligible: true },
            features: { localWorkerEnabled: true },
          });
        }
        if (String(url).endsWith('/api/v1/agent/manifest')) {
          return Response.json({ version: '1', limits });
        }
        return Response.json({
          work: {
            id: 'wrk_asr_1',
            revision: 3,
            audioMaster: { voice: { file: { fileId: 'med_1', byteSize }, durationMs }, subtitles: { scriptText: '', cues: [] } },
          },
        });
      },
    });
    const promise = client.workflows['generate-subtitles']({
      workId: 'wrk_asr_1', executionMode: 'local-worker', poll: false, payload: { source: 'voice' },
    });
    return { promise, posts };
  }

  const fullLimits = { audioMaxBytes: 20971520, localWorkerAsrMaxInputBytes: MAX_BYTES, localWorkerAsrMaxDurationMs: MAX_MS };

  // Exact boundary allowed
  const ok = await runCase({ limits: fullLimits, byteSize: MAX_BYTES, durationMs: MAX_MS });
  const res = await ok.promise;
  assert.equal(res.status, 'queued');
  assert.equal(ok.posts.length, 1);

  // 1 byte over limit -> zero dispatch, reports actual/allowed/upload limit and SRT alternative
  const overBytes = await runCase({ limits: fullLimits, byteSize: MAX_BYTES + 1, durationMs: 120000 });
  await assert.rejects(overBytes.promise, /7864225 B exceeds limit 7864224 B[\s\S]*20971520 B[\s\S]*external SRT/);
  assert.equal(overBytes.posts.length, 0);

  // 1 ms over duration -> zero dispatch
  const overMs = await runCase({ limits: fullLimits, byteSize: 1000, durationMs: MAX_MS + 1 });
  await assert.rejects(overMs.promise, /300001 ms exceeds limit 300000 ms/);
  assert.equal(overMs.posts.length, 0);

  // Both over -> reports both separately
  const overBoth = await runCase({ limits: fullLimits, byteSize: 8643440, durationMs: 360000 });
  await assert.rejects(overBoth.promise, /8643440 B exceeds limit 7864224 B; duration 360000 ms exceeds limit 300000 ms/);
  assert.equal(overBoth.posts.length, 0);

  // Old site without localWorkerAsrMax* -> proceeds without false client-side block
  const oldSite = await runCase({ limits: { audioMaxBytes: 20971520 }, byteSize: 8643440, durationMs: 360000 });
  assert.equal((await oldSite.promise).status, 'queued');
  assert.equal(oldSite.posts.length, 1);
});

test('render-shot-frames local-worker with --no-wait enqueues all selected shots and stops with details on real failure', async () => {
  const multiWork = {
    id: 'wrk_multi',
    revision: 5,
    units: [{
      id: 'uni_multi',
      shots: [
        { id: 'sht_1', referenceFrame: { startFrame: null, endFrame: null } },
        { id: 'sht_2', referenceFrame: { startFrame: null, endFrame: null } },
        { id: 'sht_3', referenceFrame: { startFrame: null, endFrame: null } },
      ],
    }],
  };
  const posted = [];
  await withWorkflowServer((req, payload) => {
    if (req.url === '/api/v1/membership/me') return { body: {
      localWorkerAccess: { eligible: true },
      membership: { plan: 'creator', isMember: true, status: 'active', entitlements: { workerConcurrency: 1 } },
      features: { localWorkerEnabled: true },
    } };
    if (req.url === '/api/v1/agent/manifest') return { body: { contractVersion: 1 } };
    if (req.url === '/api/v1/works/wrk_multi' && req.method === 'GET') return { body: { work: multiWork } };
    if (req.url === '/api/v1/works/wrk_multi/local-worker-jobs' && req.method === 'POST') {
      posted.push(payload);
      return { status: 201, body: { job: { id: `wjb_${posted.length}`, status: 'queued' } } };
    }
    throw new Error(`unexpected request: ${req.method} ${req.url}`);
  }, async (client) => {
    const res = await client.workflows['render-shot-frames']({
      workId: 'wrk_multi',
      unitId: 'uni_multi',
      executionMode: 'local-worker',
      poll: false,
      payload: { shotIds: ['sht_1', 'sht_2', 'sht_3'], frameRole: 'start' },
    });
    assert.equal(res.jobs.length, 3);
    assert.deepEqual(res.jobs.map((j) => j.status), ['queued', 'queued', 'queued']);
    assert.deepEqual(posted.map((p) => p.payload.shotId), ['sht_1', 'sht_2', 'sht_3']);
    assert.equal(res.failed, undefined);
  });

  // Stops on real failure on the 2nd shot and returns both queued jobs and failure details
  const failPosts = [];
  await withWorkflowServer((req, payload) => {
    if (req.url === '/api/v1/membership/me') return { body: {
      localWorkerAccess: { eligible: true },
      membership: { plan: 'creator', isMember: true, status: 'active', entitlements: { workerConcurrency: 1 } },
      features: { localWorkerEnabled: true },
    } };
    if (req.url === '/api/v1/agent/manifest') return { body: { contractVersion: 1 } };
    if (req.url === '/api/v1/works/wrk_multi' && req.method === 'GET') return { body: { work: multiWork } };
    if (req.url === '/api/v1/works/wrk_multi/local-worker-jobs' && req.method === 'POST') {
      failPosts.push(payload);
      if (failPosts.length === 2) {
        return { status: 201, body: { job: { id: 'wjb_fail', status: 'failed', error: { code: 'INVALID', message: 'bad shot' } } } };
      }
      return { status: 201, body: { job: { id: `wjb_${failPosts.length}`, status: 'queued' } } };
    }
    throw new Error(`unexpected request: ${req.method} ${req.url}`);
  }, async (client) => {
    const res = await client.workflows['render-shot-frames']({
      workId: 'wrk_multi',
      unitId: 'uni_multi',
      executionMode: 'local-worker',
      poll: false,
      payload: { shotIds: ['sht_1', 'sht_2', 'sht_3'], frameRole: 'start' },
    });
    assert.equal(failPosts.length, 2);
    assert.equal(res.jobs.length, 2);
    assert.equal(res.failed.length, 1);
    assert.equal(res.failed[0].shotId, 'sht_2');
    assert.equal(res.failed[0].status, 'failed');
  });
});

test('CLI JSON preserves only exact asr_quota_exhausted reason for generate-subtitles HTTP 402', async (t) => {
  const workId = 'wrk_01JFK8X2M9Q4R7T2';
  const requests = [];
  let scenario = {
    status: 402,
    error: { code: 'INSUFFICIENT_CREDITS', message: 'Quota exhausted.' },
  };
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (req.method === 'GET' && req.url === `/api/v1/works/${workId}`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ work: { id: workId, revision: 3 } }));
      return;
    }
    res.writeHead(scenario.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: scenario.error }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(join(tmpdir(), 'makucut-asr-402-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const runCli = async (args, { json = true } = {}) => {
    requests.length = 0;
    const result = await execFileAsync(process.execPath, [
      join(SKILL_ROOT, 'scripts/makucut.mjs'),
      ...args,
      '--config', join(dir, 'connection.env'),
      '--base-url', baseUrl,
      ...(json ? ['--output', 'json'] : []),
    ], {
      env: { ...process.env, MAKUCUT_TOKEN: 'mc_dlg_asr402_cli_test', MAKUCUT_BASIC_AUTH: '' },
    }).catch((err) => err);
    return {
      code: result.code ?? 0,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      requests: [...requests],
      parsed: json ? JSON.parse(result.stdout) : null,
    };
  };

  const subtitleArgs = [
    'generate-subtitles',
    '--work-id', workId,
    '--revision', '3',
    '--execution-mode', 'platform',
    '--json', JSON.stringify({ source: 'voice', language: 'zh', executionMode: 'platform', confirmPlatform: true }),
  ];

  // Positive: generate-subtitles + HTTP 402 + exact reason=asr_quota_exhausted
  scenario = {
    status: 402,
    error: {
      code: 'INSUFFICIENT_CREDITS',
      message: 'ASR 转字幕次数已到限额，购买积分包后可恢复额度。',
      reason: 'asr_quota_exhausted',
      feature: 'asr',
      freeRemaining: 0,
      paidRemaining: 0,
      catalogEndpoint: '/api/v1/payments/catalog',
      checkoutEndpoint: '/api/v1/payments/checkout',
    },
  };
  const exhaustedJson = await runCli(subtitleArgs);
  assert.equal(exhaustedJson.code, 1);
  assert.equal(exhaustedJson.stderr, '');
  assert.equal(exhaustedJson.requests.length, 2);
  assert.equal(exhaustedJson.parsed.ok, false);
  assert.equal(exhaustedJson.parsed.error.httpStatus, 402);
  assert.equal(exhaustedJson.parsed.error.code, 'INSUFFICIENT_CREDITS');
  assert.deepEqual(exhaustedJson.parsed.error.context, { reason: 'asr_quota_exhausted' });

  // Regression: default text mode still reports the error context on stderr
  const exhaustedText = await runCli(subtitleArgs, { json: false });
  assert.equal(exhaustedText.code, 1);
  assert.equal(exhaustedText.requests.length, 2);
  assert.match(exhaustedText.stderr, /asr_quota_exhausted/);

  // Negative 1: other 402 reason is dropped while numeric credit fields remain
  scenario = {
    status: 402,
    error: {
      code: 'INSUFFICIENT_CREDITS',
      message: '可用积分不足，请充值后重试。',
      reason: 'credit_balance_low',
      availableCredits: 5,
      requiredCredits: 20,
    },
  };
  const otherReason = await runCli(subtitleArgs);
  assert.equal(otherReason.code, 1);
  assert.equal(otherReason.requests.length, 2);
  assert.deepEqual(otherReason.parsed.error.context, { availableCredits: 5, requiredCredits: 20 });

  // Negative 2: missing reason stays empty
  scenario = {
    status: 402,
    error: { code: 'INSUFFICIENT_CREDITS', message: '需要积分才能继续操作。' },
  };
  const missingReason = await runCli(subtitleArgs);
  assert.equal(missingReason.code, 1);
  assert.equal(missingReason.requests.length, 2);
  assert.deepEqual(missingReason.parsed.error.context, {});

  // Negative 3: non-402 status does not pass through asr_quota_exhausted
  scenario = {
    status: 409,
    error: {
      code: 'REVISION_CONFLICT',
      message: 'Conflict.',
      reason: 'asr_quota_exhausted',
    },
  };
  const non402 = await runCli(subtitleArgs);
  assert.equal(non402.code, 1);
  assert.equal(non402.requests.length, 2);
  assert.deepEqual(non402.parsed.error.context, {});

  // Negative 4: other commands do not pass through asr_quota_exhausted on HTTP 402
  scenario = {
    status: 402,
    error: {
      code: 'INSUFFICIENT_CREDITS',
      message: 'Quota exhausted.',
      reason: 'asr_quota_exhausted',
    },
  };
  const otherCommand = await runCli([
    'patch-work',
    '--work-id', workId,
    '--revision', '3',
    '--json', '{}',
  ]);
  assert.equal(otherCommand.code, 1);
  assert.equal(otherCommand.requests.length, 1);
  assert.equal(otherCommand.parsed.error.httpStatus, 402);
  assert.deepEqual(otherCommand.parsed.error.context, {});
});

test('directed asset uses the post-create revision and wjb_ queries use the work queue', async () => {
  const posts = [];
  const reads = [];
  const direction = { workerId: 'wtk_12345678', channel: 'fake', model: 'fake' };
  await withWorkflowServer((req, payload) => {
    if (req.url === '/api/v1/membership/me') return { body: {
      membership: { plan: 'creator', isMember: true, status: 'active', entitlements: { workerConcurrency: 1 } },
      localWorkerAccess: { eligible: true }, features: { localWorkerEnabled: true },
    } };
    if (req.url === '/api/v1/agent/manifest') return { body: { contractVersion: 1 } };
    if (req.url === WORKFLOW_PATH + '/assets') return { body: { asset: WORKFLOW_WORK.assets[0], revision: 2 } };
    if (req.url === WORKFLOW_PATH) return { body: { work: WORKFLOW_WORK } };
    if (req.url === WORKFLOW_PATH + '/local-worker-jobs') {
      posts.push(payload);
      return { body: { job: { id: 'wjb_test', status: 'queued' } } };
    }
    if (req.url === WORKFLOW_PATH + '/local-worker-jobs/wjb_test') {
      reads.push(req.method);
      return { body: { job: { id: 'wjb_test', status: 'succeeded' } } };
    }
    throw new Error(req.url);
  }, async (client, baseUrl) => {
    const build = client.workflows['build-assets'];
    const opts = { workId: 'wrk_test', executionMode: 'local-worker', poll: false };
    await build({ ...opts, revision: 1, payload: { assets: [{ kind: 'character', name: 'Test' }], direction } });
    await build({ ...opts, revision: 2, payload: { assetIds: ['ast_test'] } });
    await assert.rejects(build({ ...opts, revision: 1, payload: { assetIds: ['ast_test'], direction } }), /revision/);
    assert.deepEqual(posts, [
      { type: 'asset_image', payload: { assetId: 'ast_test', direction: { ...direction, revision: 2, platformCredits: 0 } } },
      { type: 'asset_image', payload: { assetId: 'ast_test' } },
    ]);
    for (const cmd of ['get-job', 'wait-job']) {
      await execFileAsync(process.execPath, [join(SKILL_ROOT, 'scripts/makucut.mjs'), cmd,
        '--work-id', 'wrk_test', '--job-id', 'wjb_test'], {
        env: { ...process.env, MAKUCUT_BASE_URL: baseUrl, MAKUCUT_TOKEN: 'mc_dlg_fake', MAKUCUT_BASIC_AUTH: '' },
      });
    }
    assert.deepEqual(reads, ['GET', 'GET']);
  });
});
