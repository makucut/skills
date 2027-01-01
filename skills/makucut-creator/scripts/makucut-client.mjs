import { createHash, randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { basename, extname } from 'node:path';
import { createMakucutWorkflows } from './makucut-workflows.mjs';

class RecordingLimitError extends Error {
  name = 'RecordingLimitError';
}

async function recordingBlob(filePath, limits) {
  const max = limits?.audioMaxBytes;
  const allowed = limits?.audioMimeTypes;
  if (!Number.isSafeInteger(max) || max <= 0 || !Array.isArray(allowed)) {
    throw new RecordingLimitError('无法核对站点 manifest 音频限制。请先检查站点版本。');
  }
  const file = await openAsBlob(filePath);
  if (!file.size || file.size > max) {
    throw new RecordingLimitError(`文件实际 ${file.size} 字节，允许 1 至 ${max} 字节（上限 ${max / 1048576} MiB）。请另选文件或自行重新导出。`);
  }
  // Match the upload endpoint's magic bytes, including audio-only MP4 and WebM.
  const h = Buffer.from(await file.slice(0, 44).arrayBuffer());
  const tag = h.toString('latin1', 0, 4);
  const mime = tag === 'RIFF' && h.toString('latin1', 8, 12) === 'WAVE' ? 'audio/wav'
    : tag === 'OggS' ? 'audio/ogg'
    : h.toString('hex', 0, 4) === '1a45dfa3' ? 'audio/webm'
    : tag.startsWith('ID3') || (h[0] === 255 && (h[1] & 224) === 224) ? 'audio/mpeg'
    : h.length >= 12 && h.toString('latin1', 4, 8) === 'ftyp' ? 'audio/mp4' : null;
  if (!mime || !allowed.includes(mime)) {
    const names = {'audio/mpeg':'MP3','audio/mp4':'M4A（音频 MP4）','audio/wav':'WAV','audio/ogg':'OGG','audio/webm':'WebM 音频'};
    const actual = mime || (tag === 'fLaC' ? 'FLAC' : '无法识别');
    throw new RecordingLimitError(`文件格式为 ${actual}。请重新导出为站点支持的格式（${Object.keys(names).filter(k => allowed.includes(k)).map(k => names[k]).join('、')}）。`);
  }
  // Only exact, contiguous PCM data establishes duration here. Never estimate from bitrate.
  if (mime === 'audio/wav' && h.length === 44 && h.toString('latin1',12,16) === 'fmt ' &&
      h.readUInt32LE(16) === 16 && h.readUInt16LE(20) === 1 && h.toString('latin1',36,40) === 'data' &&
      h.readUInt32LE(40) === file.size - 44) {
    const rate = h.readUInt32LE(24) * h.readUInt16LE(32);
    if (rate && rate === h.readUInt32LE(28) && file.size - 44 > rate * 600) {
      throw new RecordingLimitError(`音频实际 ${(file.size - 44) / rate} 秒，最长 600 秒。请自行裁剪或另选文件。`);
    }
  }
  return file.slice(0, file.size, mime);
}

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
      if (res.status === 413 && reqOptions.formData?.get('disposition') === 'candidate') {
        const traceId = [res.headers.get('x-request-id'), res.headers.get('x-trace-id'), res.headers.get('cf-ray'),
          parsed?.traceId, parsed?.requestId, parsed?.error?.traceId, parsed?.error?.requestId]
          .find(id => typeof id === 'string' && /^(?:[a-f0-9-]{8,64}(?:-[A-Z]{3})?|(?:req|request|trace)[_-][a-z0-9_-]{4,58})$/i.test(id)
            && redact(id) === id && !/secret|token|signature|bearer|basic|mc_|sk[-_]/i.test(id));
        throw new MakucutApiError(413, {
          code: 'PAYLOAD_TOO_LARGE',
          message: '上传入口拒绝请求。保留草稿，先用 list-recordings 核对候选，反馈 HTTP 413 和可用追踪号。禁止自动重试、改键、擅自压缩或直接换轨。',
          ...(traceId ? { traceId } : {}),
        });
      }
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

  async function recordingWork(workId) {
    const { mvV5 } = await client.getMvPresets();
    if (mvV5?.version !== 'mv-v5.1' || !Array.isArray(mvV5.features) || !mvV5.features.includes('recordings')) {
      throw new Error('Site requires mv-v5.1 recordings. Stop without direct upload.');
    }
    const { work } = await client.getWork(workId);
    if (!workId || work?.id !== workId || work.subType !== 'mv' || work.demo?.enabled ||
        work.pipelineBinding?.pipelineId !== 'mv_song_v1' || work.mv?.version !== mvV5.version ||
        !Array.isArray(work.mv.recordings)) throw new Error('Expected this work to support V5 recordings.');
    return work;
  }

  function recordingRef(work, { candidateId, fileId }) {
    const matches = work.mv.recordings.filter(r => r.candidateId === candidateId && r.fileId === fileId);
    const refs = work.mvMedia?.filter(m => m.file.fileId === fileId) ?? [];
    const { file, origin } = refs[0] ?? {};
    const take = matches[0];
    if (!candidateId || !/^med_[A-Za-z0-9_-]+$/.test(fileId) || matches.length !== 1 || refs.length !== 1 ||
        !['song', 'instrumental'].includes(take.type) || !['uploaded', 'generated'].includes(origin) ||
        file.role !== 'audio' || !file.mimeType.startsWith('audio/') || file.durationMs !== take.durationMs ||
        !(take.durationMs > 0)) throw new Error('Recording or audio reference mismatch in this work.');
    return { ...take, origin, sha256: file.sha256, byteSize: file.byteSize, mimeType: file.mimeType };
  }

  function requireRecordingWrite({ revision, idempotencyKey }) {
    if (!Number.isSafeInteger(revision) || revision < 1 || typeof idempotencyKey !== 'string' ||
        !/^[A-Za-z0-9_.:-]{8,128}$/.test(idempotencyKey)) throw new Error('Provide revision and Idempotency-Key.');
  }

  const client = {
    // --- Discovery & Account ---
    getManifest: () => request('/api/v1/agent/manifest', { auth: false }),
    whoami: () => request('/api/v1/me'),
    getMembership: () => request('/api/v1/membership/me'),
    getFrameReferences: (workId, shotId, unitId, frameRole, routeId) => {
      const query = new URLSearchParams({unitId, frameRole});
      if (routeId) query.set('routeId', routeId);
      return request('/api/v1/works/' + enc(workId) + '/shots/' + enc(shotId) + '/frame-references?' + query);
    },
    getReferencePrompts: (workId, { stage = 'outline', unitId, shotId } = {}) => {
      const params = new URLSearchParams({ stage });
      if (unitId) params.set('unitId', unitId);
      if (shotId) params.set('shotId', shotId);
      return request(`/api/v1/works/${enc(workId)}/reference-prompts?${params.toString()}`);
    },
    createLocalWorkerJob: (workId, type, payload, idempotencyKey = true) => request(
      `/api/v1/works/${enc(workId)}/local-worker-jobs`,
      { method: 'POST', idempotencyKey, body: { type, payload } },
    ),
    getLocalWorkerJob: (workId, jobId) => request(
      `/api/v1/works/${enc(workId)}/local-worker-jobs/${enc(jobId)}`,
    ),
    getPresets: () => request('/api/v1/presets'),
    listPresets: () => request('/api/v1/me/presets'),
    createPreset: (body, idempotencyKey) => request('/api/v1/me/presets', { method: 'POST', body, idempotencyKey }),
    updatePreset: (id, revision, preset, idempotencyKey) => request('/api/v1/me/presets/' + enc(id),
      { method: 'PATCH', revision, body: { revision, preset }, idempotencyKey }),
    getMvPresets: (locale = 'zh-CN', pipeline = 'mv_song_v1') => {
      if (!['mv_song_v1', 'visual_led_v1'].includes(pipeline)) throw Error('Unknown preset pipeline.');
      return request('/api/v1/presets?pipelineId=' + pipeline + '&locale=' + enc(locale));
    },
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
    patchWork: (workId, revision, payload, idempotencyKey) =>
      request(`/api/v1/works/${enc(workId)}`, {
        method: 'PATCH',
        revision,
        idempotencyKey: payload?.mvChange ? (idempotencyKey ?? true) : undefined,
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
    editAssetText: async (workId, assetId, revision, fields, save = false) => {
      const keys = Object.keys(fields ?? {});
      const key = keys[0];
      if (keys.length !== 1 || !['description','prompt'].includes(key) || typeof fields[key] !== 'string' ||
          !Number.isSafeInteger(revision) || revision < 1) {
        throw new Error('Supply a revision and exactly one string field: description or prompt.');
      }
      const path = '/api/v1/works/' + enc(workId) + '/assets/' + enc(assetId);
      const body = { revision, [key]:fields[key] };
      if (!save) return request(path + '/preview-text', {method:'POST', revision, body});
      const saved = await request(path, {method:'PATCH', revision, body});
      const {work} = await client.getWork(workId);
      const asset = work.assets.find(a => a.id === assetId);
      if (work.id !== workId || work.revision !== saved.revision || asset?.[key] !== fields[key]) {
        throw new Error('Asset saved but readback differs. Inspect get-work before retrying.');
      }
      return {workId, assetId, revision:work.revision, field:key, value:asset[key], verified:true};
    },
    patchShot: (workId, unitId, shotId, revision, payload, idempotencyKey) =>
      request(`/api/v1/works/${enc(workId)}/units/${enc(unitId)}/shots/${enc(shotId)}`, {
        method: 'PATCH',
        idempotencyKey,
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
    setPoster: async (workId,aspect,{revision:rev,file,shotId,frame,clear})=>{
      if(!['9:16','16:9'].includes(aspect) || [file,shotId,clear].filter(x=>x!==undefined).length!==1 ||
        (shotId!==undefined ? typeof shotId!=='string'||!shotId||!['startFrame','endFrame'].includes(frame) : frame!==undefined) ||
        (clear!==undefined && !['upload','shot'].includes(clear)) || (file!==undefined && (typeof file!=='string'||!file)))
        throw new Error('Expected aspect 9:16 or 16:9 and exactly one poster source. See set-poster --help.');
      const revision=await resolveRevision(workId,rev);
      const path=`/api/v1/works/${enc(workId)}/poster`;
      if(file){
        const {blob,filename}=await readFileAsBlob(file);
        const fd=new FormData();
        fd.set('file',blob,filename);
        fd.set('revision',String(revision));
        fd.set('aspect',aspect);
        return request(path+'/upload',{method:'POST',revision,formData:fd});
      }
      return request(path,{method:'POST',revision,body:{revision,aspect,...(clear?{clear}:{shotId,frame})}});
    },
    uploadShotMedia: async (workId, unitId, shotId, filePath, opts = {}) => {
      const revision = await resolveRevision(workId, opts.revision);
      const { blob, filename } = await readFileAsBlob(filePath);
      const fd = new FormData();
      fd.set('file', blob, filename);
      if (opts.expectedSha256 && createHash('sha256').update(new Uint8Array(await blob.arrayBuffer())).digest('hex') !== opts.expectedSha256) {
        throw new Error('Selected image changed before upload.');
      }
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
    listRecordings: async (workId) => {
      const work = await recordingWork(workId);
      return { workId, revision: work.revision, master: work.mv.master,
        recordings: work.mv.recordings.map(take => recordingRef(work, take)) };
    },

    uploadRecording: async (workId, filePath, options) => {
      requireRecordingWrite(options);
      const { type, revision, idempotencyKey } = options;
      if (!['song', 'instrumental'].includes(type)) throw new Error('Expected song or instrumental.');
      await recordingWork(workId);
      const blob = await recordingBlob(filePath, (await client.getManifest()).limits);
      const filename = basename(filePath);
      const formData = new FormData();
      formData.set('kind', 'voice');
      formData.set('type', type);
      formData.set('revision', String(revision));
      formData.set('disposition', 'candidate');
      formData.set('file', blob, filename);
      // Keep the original revision on replay. The server checks the receipt before conflicts.
      const receipt = await request('/api/v1/works/' + enc(workId) + '/audio/upload',
        { method: 'POST', revision, idempotencyKey, formData });
      const recording = recordingRef(await recordingWork(workId), receipt.recording);
      if (recording.type !== type || recording.origin !== 'uploaded' ||
          recording.sha256 !== createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex')) {
        throw new Error('Upload receipt mismatch. Inspect recordings before retrying.');
      }
      return { workId, revision: receipt.revision, recording, trackVersion: receipt.trackVersion };
    },

    previewRecording: async (workId, selection) => {
      const work = await recordingWork(workId);
      const recording = recordingRef(work, selection);
      const response = await request('/api/v1/works/' + enc(workId) + '/media/' + enc(recording.fileId),
        { rawResponse: true });
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== recording.byteSize || createHash('sha256').update(bytes).digest('hex') !== recording.sha256) {
        throw new Error('Recording digest mismatch.');
      }
      return { workId, revision: work.revision, recording, bytes };
    },

    adoptRecording: async (workId, options) => {
      requireRecordingWrite(options);
      const { revision, idempotencyKey, candidateId, fileId, confirm } = options;
      if (confirm !== true) throw new Error('Adoption replaces the master. Use --confirm after review.');
      const before = await recordingWork(workId);
      if (before.revision !== revision) throw new Error('REVISION_CONFLICT: refresh the recording list.');
      const recording = recordingRef(before, options);
      const version = (before.mv.master?.trackVersion ?? 0) +
        (before.mv.master?.fileId === fileId && before.audioMaster.voice.file?.fileId === fileId ? 0 : 1);
      const saved = await request('/api/v1/works/' + enc(workId), { method: 'PATCH', revision, idempotencyKey,
        body: { revision, mvChange: { op: 'adopt', candidateId, fileId } } });
      const after = await recordingWork(workId);
      const master = after.mv.master;
      if (after.revision !== saved.work?.revision || master?.fileId !== fileId || master.type !== recording.type ||
          master.trackVersion !== version || after.audioMaster.voice.file?.fileId !== fileId) {
        throw new Error('Master readback mismatch. Inspect work before any further changes.');
      }
      return { workId, revision: after.revision, master, requiresTimingReview: master.type === 'song' && !after.confirmedTimingHash };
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
    downloadVideoPack: async (workId, jobId) => {
      const response = await request(
        `/api/v1/works/${enc(workId)}/export/video-pack/${enc(jobId)}/download`,
        { rawResponse: true },
      );
      return Buffer.from(await response.arrayBuffer());
    },
    downloadMedia: async (workId, fileName) => {
      const response = await request(
        `/api/v1/works/${enc(workId)}/media/${enc(fileName)}`,
        { rawResponse: true },
      );
      const bytes = Buffer.from(await response.arrayBuffer());
      return {
        bytes,
        byteSize: bytes.byteLength,
        contentType: response.headers?.get?.('content-type') ?? null,
      };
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
    generateAudio: async (workId, revision, payload) => {
      const body = withRevision(payload, revision);
      if (body.kind === 'song') {
        // Omitted billingMode defaults to platform on the server. Consent stays local.
        if (body.confirmPlatform !== true) {
          const estimated =
            typeof body.quote?.finalCredits === 'number'
              ? body.quote.finalCredits
              : typeof body.expectedCredits === 'number'
                ? body.expectedCredits
                : null;
          return {
            status: 'needs_platform_confirmation',
            command: 'generate-audio',
            requiredConfirm: 'confirmPlatform: true',
            executionMode: 'platform',
            platformCreditsEstimated: estimated,
            quoteCommand: `quote --json '{"capability":"music","count":1}'`,
          };
        }
        if (body.billingMode !== undefined && body.billingMode !== 'platform') {
          throw new Error('For an existing song use upload-audio --kind voice.');
        }
        delete body.confirmPlatform;
      }
      return request(`/api/v1/works/${enc(workId)}/audio/generate`, {
        method: 'POST',
        revision,
        idempotencyKey: true,
        body,
      });
    },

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
