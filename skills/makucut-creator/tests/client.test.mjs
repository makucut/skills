import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { createMakucutClient, inferDefaultAssetRole, MakucutApiError } from '../scripts/makucut-client.mjs';

const execFileAsync = promisify(execFile);

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = join(__dirname, '..');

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
      ...process.env, MAKUCUT_BASE_URL: 'http://127.0.0.1:' + server.address().port,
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
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('CLI supports --help, update-sharing shortcut flags, and --quiet / --select options', async () => {
  const cliPath = join(SKILL_ROOT, 'scripts', 'makucut.mjs');
  const { stdout } = await execFileAsync(process.execPath, [cliPath, '--help']);
  assert.match(stdout, /export-video-pack/);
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
    ...process.env,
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
