import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { basename, extname } from 'node:path';
import { createMakucutWorkflows } from './makucut-workflows.mjs';

export const DEFAULT_BASE_URL = 'https://makucut.com';

export const TERMINAL_JOB_STATUSES = new Set(['succeeded', 'failed', 'cancelled']);

/**
 * Infers the valid default upload `role` from an asset's `kind`.
 * @param {string | undefined} kind
 * @returns {'front' | 'audio' | 'primary'}
 */
export function inferDefaultAssetRole(kind) {
  if (kind === 'character') return 'front';
  if (kind === 'sfx') return 'audio';
  return 'primary';
}

const MIME_BY_EXT = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
});

/**
 * Structured API error returned by Makucut HTTP endpoints.
 */
export class MakucutApiError extends Error {
  /**
   * @param {number} status
   * @param {{ code?: string, message?: string, [key: string]: unknown }} body
   */
  constructor(status, body) {
    super(body?.message || `Makucut API request failed (${status})`);
    this.name = 'MakucutApiError';
    this.status = status;
    this.code = body?.code || 'INTERNAL_ERROR';
    /** @type {Record<string, unknown>} */
    const context = {};
    if (body && typeof body === 'object') {
      for (const [key, value] of Object.entries(body)) {
        if (key !== 'code' && key !== 'message') {
          context[key] = value;
        }
      }
    }
    this.context = context;
  }
}

/**
 * Infers a MIME type from a local file path extension.
 * @param {string} filePath
 * @returns {string}
 */
export function inferMimeType(filePath) {
  const ext = extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

/**
 * Creates a zero-dependency Makucut Agent API HTTP client.
 * Designed so both CLI scripts and a thin `@makucut/mcp` server can wrap it directly.
 *
 * @param {object} [options]
 * @param {string} [options.baseUrl]
 * @param {string} [options.token]
 * @param {string} [options.basicAuth] Optional `user:pass` for Basic-Auth-protected staging gateways
 * @param {Record<string, string>} [options.extraHeaders]
 * @param {typeof globalThis.fetch} [options.fetchImpl]
 */
export function createMakucutClient(options = {}) {
  const baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const token = options.token ? String(options.token).trim() : '';
  const basicAuth = options.basicAuth ? String(options.basicAuth).trim() : '';
  const extraHeaders = options.extraHeaders ?? {};
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const basicPassword = basicAuth.slice(basicAuth.indexOf(':') + 1);
  const secrets = [token, basicAuth, basicPassword, Buffer.from(basicAuth).toString('base64')].filter(Boolean);

  function redact(value) {
    if (typeof value === 'string') {
      let safe = value;
      for (const secret of secrets) safe = safe.replaceAll(secret, '[redacted]');
      return safe.replace(/\b(?:mc_(?:dlg|wrk)_|sk[-_])[\w-]+/gi, '[redacted]')
        .replace(/\b(Bearer|Basic)\s+[\w+./=-]+/gi, '$1 [redacted]');
    }
    if (Array.isArray(value)) return value.map(redact);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !/authorization|token|password|secret|api[_-]?key|credential/i.test(key))
      .map(([key, entry]) => [redact(key), redact(entry)]));
  }

  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch implementation is required (Node 22+ built-in fetch or custom fetchImpl).');
  }

  /**
   * @param {string} path
   * @param {object} [reqOptions]
   * @param {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} [reqOptions.method]
   * @param {unknown} [reqOptions.body]
   * @param {Blob} [reqOptions.rawBody]
   * @param {boolean} [reqOptions.rawResponse]
   * @param {FormData} [reqOptions.formData]
   * @param {number} [reqOptions.revision]
   * @param {boolean|string} [reqOptions.idempotencyKey]
   * @param {boolean} [reqOptions.auth] Set false for anonymous endpoints like manifest
   * @param {Record<string, string>} [reqOptions.headers] Per-request headers (e.g. `Origin`)
   */
  async function request(path, reqOptions = {}) {
    const method = reqOptions.method ?? 'GET';
    const headers = new Headers();

    for (const [k, v] of Object.entries(extraHeaders)) {
      if (v !== undefined && v !== null && String(v) !== '') {
        headers.set(k, String(v));
      }
    }

    for (const [k, v] of Object.entries(reqOptions.headers ?? {})) {
      if (v !== undefined && v !== null && String(v) !== '') {
        headers.set(k, String(v));
      }
    }

    const useAuth = reqOptions.auth !== false;
    const encodedBasicAuth = basicAuth
      ? Buffer.from(basicAuth, 'utf8').toString('base64')
      : '';

    if (useAuth && token) {
      // The outer gateway reads Authorization, while the application reads the
      // delegated Bearer token. With both configured, keep the two credential
      // layers separate and let the gateway map the application token upstream.
      if (basicAuth) {
        headers.set('Authorization', `Basic ${encodedBasicAuth}`);
        headers.set('X-Makucut-Authorization', `Bearer ${token}`);
      } else {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } else if (basicAuth && !headers.has('Authorization')) {
      headers.set('Authorization', `Basic ${encodedBasicAuth}`);
    }

    if (reqOptions.revision !== undefined && reqOptions.revision !== null) {
      headers.set('If-Match', `"${reqOptions.revision}"`);
    }

    if (reqOptions.idempotencyKey) {
      const key =
        typeof reqOptions.idempotencyKey === 'string'
          ? reqOptions.idempotencyKey
          : `mc_${randomUUID().replace(/-/g, '')}`;
      headers.set('Idempotency-Key', key);
    }

    /** @type {BodyInit | undefined} */
    let bodyInit;
    if (reqOptions.rawBody) {
      headers.set('Content-Type', 'application/octet-stream');
      bodyInit = reqOptions.rawBody;
    } else if (reqOptions.formData) {
      bodyInit = reqOptions.formData;
    } else if (reqOptions.body !== undefined) {
      headers.set('Content-Type', 'application/json');
      bodyInit = JSON.stringify(reqOptions.body);
    }

    const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    let res;
    try {
      res = await fetchFn(url, { method, headers, body: bodyInit, redirect: 'error' });
    } catch (error) {
      const failure = new Error(redact(error instanceof Error ? error.message : 'Makucut network request failed.'));
      failure.name = 'MakucutTransportError';
      throw failure;
    }

    if (res.ok && reqOptions.rawResponse) return res;

    if (res.status === 204) {
      return { ok: true };
    }

    const text = await res.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const errBody =
        parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error
          ? parsed.error
          : { code: 'HTTP_ERROR', message: text || `Request failed with status ${res.status}` };
      const failure = new MakucutApiError(res.status, redact(errBody));
      failure.operation = redact(parsed?.operation);
      throw failure;
    }

    return parsed;
  }

  /**
   * Builds a Blob from a local file path without loading base64 into model context.
   * @param {string} filePath
   */
  async function readFileAsBlob(filePath) {
    const mimeType = inferMimeType(filePath);
    const blob = await openAsBlob(filePath, { type: mimeType });
    return { blob, filename: basename(filePath) };
  }

  /**
   * @param {Record<string, unknown> | undefined} payload
   * @param {number | undefined} revision
   */
  function withRevision(payload, revision) {
    const base = payload && typeof payload === 'object' ? { ...payload } : {};
    if (revision !== undefined && revision !== null) {
      base.revision = revision;
    }
    return base;
  }

  const enc = (value) => encodeURIComponent(String(value));

  /**
   * Resolves the `Origin` header for checkout. The server validates it, so always
   * send a normalized absolute origin and default to the API base URL origin.
   * @param {string | undefined} origin
   */
  function resolveCheckoutOrigin(origin) {
    const raw = origin !== undefined && origin !== null && String(origin).trim() ? String(origin).trim() : baseUrl;
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error(`Invalid checkout origin: ${raw}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Invalid checkout origin: ${raw}`);
    }
    return parsed.origin;
  }

  /**
   * Resolves an explicit revision or fetches the latest work revision automatically
   * so direct upload commands never fail with a preventable 400 missing-revision error.
   * @param {string} workId
   * @param {number | undefined | null} revision
   */
  async function resolveRevision(workId, revision) {
    if (revision !== undefined && revision !== null) {
      return revision;
    }
    const res = await request(`/api/v1/works/${enc(workId)}`);
    const latest = res?.work?.revision;
    if (typeof latest !== 'number') {
      throw new Error(`Unable to determine current revision for work ${workId}. Pass --revision explicitly.`);
    }
    return latest;
  }

  const client = {
    // --- Discovery & Account ---
    getManifest: () => request('/api/v1/agent/manifest', { auth: false }),
    whoami: () => request('/api/v1/me'),
    getMembership: () => request('/api/v1/membership/me'),
    createLocalWorkerJob: (workId, type, payload, idempotencyKey = true) => request(
      `/api/v1/works/${enc(workId)}/local-worker-jobs`,
      { method: 'POST', idempotencyKey, body: { type, payload } },
    ),
    getLocalWorkerJob: (workId, jobId) => request(
      `/api/v1/works/${enc(workId)}/local-worker-jobs/${enc(jobId)}`,
    ),
    getPresets: () => request('/api/v1/presets'),
    getMvPresets: (locale = 'zh-CN') => request('/api/v1/presets?pipelineId=mv_song_v1&locale=' + enc(locale)),
    exportTable: (id, scope) => request('/api/v1/works/' + enc(id) + '/tables/' + enc(scope)),
    preflightTable: (id, document) => request('/api/v1/works/' + enc(id) + '/tables/' + enc(document.scope) + '/preflight',
      { method: 'POST', body: { document } }),
    applyTable: (id, body, idempotencyKey) => {
      if (!idempotencyKey || body?.document?.workId !== id || body.confirmed !== true ||
          !Array.isArray(body.confirmedDeleteIds) || !/^[0-9a-f]{64}$/.test(body.changeDigest)) {
        throw new Error('Provide the reviewed document, digest, confirmation, deletion IDs and a stable idempotency key.');
      }
      return request('/api/v1/works/' + enc(id) + '/tables/' + enc(body.document.scope) + '/apply',
        { method: 'POST', body, idempotencyKey, headers: { 'If-Match': '"' + body.document.expectedRevision + '"' } });
    },
    completeShots: (id, body) => request('/api/v1/works/' + enc(id) + '/shots/complete', { method: 'POST', body }),
    estimateShots: (id, unitId, body) => request('/api/v1/works/' + enc(id) + '/units/' + enc(unitId) + '/shots/estimate',
      { method: 'POST', body }),
    listWorks: () => request('/api/v1/works'),
    getWork: (workId) => request(`/api/v1/works/${enc(workId)}`),
    getAgentState: (workId) => request(`/api/v1/works/${enc(workId)}/agent-state`),
    getPreviewManifest: (workId) => request(`/api/v1/works/${enc(workId)}/preview-manifest`),
    quote: (payload) => request('/api/v1/billing/quote', { method: 'POST', body: payload }),

    // --- Editable draft transfer ---
    getTransferManifest: (workId) => request(`/api/v1/works/${enc(workId)}/transfer-manifest`),
    downloadTransferFile: (workId, fileId) => request(
      `/api/v1/works/${enc(workId)}/transfer-media/${enc(fileId)}`, { rawResponse: true },
    ),
    beginTransfer: (bundle) => request('/api/v1/work-transfers', { method: 'POST', body: bundle }),
    uploadTransferFile: (workId, fileId, rawBody) => request(
      `/api/v1/work-transfers/${enc(workId)}/media/${enc(fileId)}/upload`, { method: 'PUT', rawBody },
    ),
    completeTransfer: (workId) => request(`/api/v1/work-transfers/${enc(workId)}/complete`, { method: 'POST' }),
    verifyTransfer: (workId) => request(`/api/v1/work-transfers/${enc(workId)}/verify`),

    // --- ASR Quota & Payments ---
    getAsrQuota: () => request('/api/v1/billing/asr-quota'),
    getPaymentsCatalog: () => request('/api/v1/payments/catalog'),
    /**
     * Creates a Creem checkout session. `Origin` is required by the server and
     * defaults to the API base URL origin; a unique `Idempotency-Key` is generated.
     * Returns `{ orderId, checkoutUrl }`.
     *
     * @param {{ sku: string, returnUrl?: string, origin?: string }} input
     */
    createCheckout: (input = {}) => {
      const sku = typeof input.sku === 'string' ? input.sku.trim() : '';
      if (!sku) {
        throw new Error('createCheckout requires a non-empty sku.');
      }
      const returnUrl =
        typeof input.returnUrl === 'string' && input.returnUrl.trim() ? input.returnUrl.trim() : '/me';
      if (!returnUrl.startsWith('/') || returnUrl.startsWith('//')) {
        throw new Error('createCheckout returnUrl must be a same-origin absolute path starting with a single "/".');
      }
      const origin = resolveCheckoutOrigin(input.origin);
      return request('/api/v1/payments/checkout', {
        method: 'POST',
        idempotencyKey: true,
        headers: { Origin: origin },
        body: { sku, returnUrl },
      });
    },

    // --- Works CRUD (0 Credits) ---
    createWork: (payload) => request('/api/v1/works', { method: 'POST', body: payload }),
    patchWork: (workId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}`, {
        method: 'PATCH',
        revision,
        body: withRevision(payload, revision),
      }),
    deleteWork: (workId) =>
      request(`/api/v1/works/${enc(workId)}`, {
        method: 'DELETE',
      }),

    // --- Units & Recipes (0 Credits) ---
    createUnit: (workId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/units`, {
        method: 'POST',
        revision,
        body: withRevision(payload, revision),
      }),
    patchUnit: (workId, unitId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}`, {
        method: 'PATCH',
        revision,
        body: withRevision(payload, revision),
      }),
    deleteUnit: (workId, unitId, revision) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}`, { method: 'DELETE', revision }),
    reorderUnits: (workId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/units/order`, {
        method: 'PUT',
        revision,
        body: withRevision(payload, revision),
      }),
    setRecipe: (workId, unitId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}/recipe`, {
        method: 'PATCH',
        revision,
        body: withRevision(payload, revision),
      }),

    // --- Shots & Direct Media Upload (0 Credits) ---
    createShot: (workId, unitId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}/shots`, {
        method: 'POST',
        revision,
        body: withRevision(payload, revision),
      }),
    patchShot: (workId, unitId, shotId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}/shots/${enc(shotId)}`, {
        method: 'PATCH',
        revision,
        body: withRevision(payload, revision),
      }),
    deleteShot: (workId, unitId, shotId, revision) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}/shots/${enc(shotId)}`, { method: 'DELETE', revision }),
    reorderShots: (workId, unitId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}/shots/order`, {
        method: 'PUT',
        revision,
        body: withRevision(payload, revision),
      }),
    uploadShotMedia: async (workId, unitId, shotId, filePath, opts = {}) => {
      const revision = await resolveRevision(workId, opts.revision);
      const { blob, filename } = await readFileAsBlob(filePath);
      const fd = new FormData();
      fd.set('file', blob, filename);
      if (opts.slot) {
        fd.set('slot', String(opts.slot));
      }
      fd.set('revision', String(revision));
      return request(
        `/api/v1/works/${enc(workId)}/units/${enc(unitId)}/shots/${enc(shotId)}/upload`,
        {
          method: 'POST',
          revision,
          formData: fd,
        },
      );
    },

    // --- Assets & Audio Direct Upload (0 Credits) ---
    createAsset: (workId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/assets`, {
        method: 'POST',
        revision,
        body: withRevision(payload, revision),
      }),
    uploadAssetFile: async (workId, assetId, filePath, opts = {}) => {
      let revision = opts.revision;
      let role = opts.role ?? opts.view;

      if (!role && opts.kind) {
        role = inferDefaultAssetRole(opts.kind);
      }

      // Single GET fallback if either revision or asset role needs auto-resolution.
      if (revision === undefined || revision === null || !role) {
        const workRes = await request(`/api/v1/works/${enc(workId)}`);
        const workDoc = workRes?.work;
        if (revision === undefined || revision === null) {
          if (typeof workDoc?.revision !== 'number') {
            throw new Error(`Unable to determine current revision for work ${workId}. Pass --revision explicitly.`);
          }
          revision = workDoc.revision;
        }
        if (!role) {
          const asset = Array.isArray(workDoc?.assets)
            ? workDoc.assets.find((item) => item?.id === assetId)
            : null;
          role = inferDefaultAssetRole(asset?.kind);
        }
      }

      const { blob, filename } = await readFileAsBlob(filePath);
      const fd = new FormData();
      fd.set('role', String(role));
      fd.set('revision', String(revision));
      if (opts.replaceFileId) {
        fd.set('replaceFileId', String(opts.replaceFileId));
      }
      fd.set('file', blob, filename);
      return request(`/api/v1/works/${enc(workId)}/assets/${enc(assetId)}/upload`, {
        method: 'POST',
        revision,
        formData: fd,
      });
    },
    uploadAudioFile: async (workId, filePath, opts) => {
      if (!opts || (opts.kind !== 'voice' && opts.kind !== 'bgm')) {
        throw new Error('uploadAudioFile requires options.kind to be "voice" or "bgm".');
      }
      const revision = await resolveRevision(workId, opts.revision);
      const { blob, filename } = await readFileAsBlob(filePath);
      const fd = new FormData();
      fd.set('kind', opts.kind);
      fd.set('revision', String(revision));
      fd.set('file', blob, filename);
      return request(`/api/v1/works/${enc(workId)}/audio/upload`, {
        method: 'POST',
        revision,
        formData: fd,
      });
    },

    // --- Export, Candidate & Sharing (0 Credits) ---
    exportVideoPack: async (workId, revision, payload = {}) => {
      const resolvedRevision = await resolveRevision(workId, revision);
      return request(`/api/v1/works/${enc(workId)}/export/video-pack`, {
        method: 'POST',
        revision: resolvedRevision,
        idempotencyKey: true,
        body: withRevision(payload, resolvedRevision),
      });
    },
    submitCandidate: (workId, revision, payload = {}) =>
      request(`/api/v1/works/${enc(workId)}/candidates`, {
        method: 'POST',
        revision,
        idempotencyKey: true,
        body: withRevision(payload, revision),
      }),
    updateSharing: (workId, payload) =>
      request(`/api/v1/works/${enc(workId)}/sharing`, {
        method: 'PATCH',
        body: payload,
      }),

    // --- Platform Generation APIs (Credits / BYOK) ---
    generateIdeas: (payload) =>
      request('/api/v1/ideas/generate', {
        method: 'POST',
        idempotencyKey: true,
        body: payload,
      }),
    refineOutline: (workId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/outline/refine`, {
        method: 'POST',
        revision,
        idempotencyKey: true,
        body: withRevision(payload, revision),
      }),
    splitUnits: (workId, revision, payload = {}) =>
      request(`/api/v1/works/${enc(workId)}/split-units`, {
        method: 'POST',
        revision,
        idempotencyKey: true,
        body: withRevision(payload, revision),
      }),
    generateSubtitles: (workId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/subtitles/generate`, {
        method: 'POST',
        revision,
        idempotencyKey: true,
        body: withRevision(payload, revision),
      }),
    generateAssetsBatch: (workId, revision, payload = {}) =>
      request(`/api/v1/works/${enc(workId)}/assets/generate-batch`, {
        method: 'POST',
        revision,
        idempotencyKey: true,
        body: withRevision(payload, revision),
      }),
    generateShots: (workId, unitId, revision, payload, idempotencyKey = true) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}/shots/generate`, {
        method: 'POST',
        revision,
        idempotencyKey,
        body: withRevision(payload, revision),
      }),
    generateAudio: (workId, revision, payload) =>
      request(`/api/v1/works/${enc(workId)}/audio/generate`, {
        method: 'POST',
        revision,
        idempotencyKey: true,
        body: withRevision(payload, revision),
      }),

    // --- Job Status & Safe Polling ---
    getJob: (jobId) => request(`/api/v1/jobs/${enc(jobId)}`),

    /**
     * Polls a ProductionJob until terminal status or `pending_reconcile`.
     * NEVER retries or re-submits on `pending_reconcile` — stops immediately so
     * the caller can report the jobId to the user without risk of double-charging.
     *
     * @param {string} jobId
     * @param {{ intervalMs?: number, timeoutMs?: number }} [pollOptions]
     */
    waitJob: (jobId, pollOptions = {}) => pollJob(() => client.getJob(jobId), jobId, pollOptions),
    waitLocalWorkerJob: (workId, jobId, pollOptions = {}) =>
      pollJob(() => client.getLocalWorkerJob(workId, jobId), jobId, pollOptions),
  };

  async function pollJob(getJob, jobId, pollOptions) {
    const interval = Number(pollOptions.intervalMs ?? 2000);
    const timeout = Number(pollOptions.timeoutMs ?? 300_000);
    if (!Number.isFinite(interval) || interval <= 0 || !Number.isFinite(timeout) || timeout <= 0) {
      throw new Error('Polling interval and timeout must be positive numbers.');
    }
    const intervalMs = Math.max(10, interval);
    const timeoutMs = Math.max(intervalMs, timeout);
    const deadline = Date.now() + timeoutMs;

    while (true) {
      const res = await getJob();
      const job = res?.job ?? res;
      const status = job?.status;

      if (job.delivery?.version === 1 && job.delivery.phase === 'paused') {
        return { job, status: 'paused', terminal: false, needsReconcile: false, timedOut: false };
      }
      if (status === 'pending_reconcile' || job.delivery?.phase === 'pending_reconcile') {
        return {
          job,
          status: 'pending_reconcile',
          terminal: false,
          needsReconcile: true,
          timedOut: false,
          message:
            'Job entered pending_reconcile. Stopped polling without retrying; report jobId to the user to reconcile in Studio.',
        };
      }

      if (TERMINAL_JOB_STATUSES.has(status)) {
        return {
          job,
          status,
          terminal: true,
          needsReconcile: false,
          timedOut: false,
        };
      }

      if (Date.now() >= deadline) {
        return {
          job,
          status,
          terminal: false,
          needsReconcile: false,
          timedOut: true,
          message: `Timed out after ${timeoutMs}ms waiting for job ${jobId} (last status: ${status}).`,
        };
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  return { ...client, workflows: createMakucutWorkflows(client, { baseUrl, resolveRevision }) };
}
