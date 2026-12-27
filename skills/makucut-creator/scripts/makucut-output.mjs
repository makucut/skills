const knownJobStatuses = new Set(['queued', 'running', 'pending_reconcile', 'succeeded', 'failed', 'cancelled']);
const safeId = (value, prefix) => typeof value === 'string' && value.startsWith(prefix) &&
  /^[a-zA-Z0-9_-]{10,48}$/.test(value) ? value : null;
const revisionNumber = (value) => Number.isSafeInteger(value) && value > 0 ? value : null;
const stableCode = (value, fallback) => typeof value === 'string' && /^[A-Z][A-Z0-9_]{1,60}$/.test(value) ? value : fallback;
const field = (value) => typeof value === 'string' && /^[a-zA-Z][\w.\[\]-]{0,127}$/.test(value) ? value : null;

function cleanMessage(value, fallback) {
  return typeof value === 'string' && value
    ? value.replace(/https?:\/\/[^\s<>"']+/giu, '[url]')
      .replace(/\b(?:mc_(?:dlg|wrk)_|sk[-_])[\w-]+/gi, '[redacted]')
      .replace(/\b(Bearer|Basic)\s+[\w+./=-]+/gi, '$1 [redacted]')
      .slice(0, 500)
    : fallback;
}

function retryPolicy(code) {
  if (code === 'REVISION_CONFLICT') return 'read_merge_retry';
  if (code === 'JOB_PENDING_RECONCILE') return 'manual_reconcile';
  if (['JOB_QUEUE_FULL', 'RATE_LIMITED', 'NETWORK_ERROR'].includes(code)) return 'idempotent_retry';
  return 'none';
}

function numericContext(context = {}) {
  return Object.fromEntries([
    'revision', 'currentRevision', 'expectedRevision', 'retryAfterSec',
    'retryAfterMs', 'limit', 'used', 'remaining', 'availableCredits', 'requiredCredits',
  ].filter((key) => typeof context[key] === 'number' && Number.isFinite(context[key]))
    .map((key) => [key, context[key]]));
}

function summarizeJob(job) {
  if (!job || !knownJobStatuses.has(job.status)) return null;
  return {
    id: safeId(job.id, 'job_'),
    status: job.status,
    terminal: ['succeeded', 'failed', 'cancelled'].includes(job.status),
  };
}

export function successOutput(command, result, data, flags) {
  const operation = result?.operation;
  const failedChild = result?.jobs?.find((entry) => entry.needsReconcile || entry.timedOut ||
    ['failed', 'cancelled', 'pending_reconcile'].includes(entry.status ?? entry.job?.status));
  const jobSource = failedChild?.job ?? result?.job ?? failedChild;
  const job = summarizeJob(jobSource);
  const needsReconcile = Boolean(result?.needsReconcile || failedChild?.needsReconcile || job?.status === 'pending_reconcile');
  const timedOut = Boolean(result?.timedOut || failedChild?.timedOut);
  const jobFailed = Boolean(job && ['failed', 'cancelled'].includes(job.status));
  const ids = operation?.entityIds ?? {};
  const entityIds = Object.fromEntries([
    ['unitId', safeId(ids.unitId ?? result?.unit?.id ?? flags['unit-id'], 'uni_')],
    ['shotId', safeId(ids.shotId ?? result?.shot?.id ?? flags['shot-id'], 'sht_')],
    ['assetId', safeId(ids.assetId ?? result?.asset?.id ?? flags['asset-id'], 'ast_')],
    ['fileId', safeId(ids.fileId ?? result?.file?.fileId, 'med_')],
    ['jobId', job?.id ?? safeId(ids.jobId ?? flags['job-id'], 'job_')],
  ].filter(([, id]) => id));
  const ok = !needsReconcile && !timedOut && !jobFailed;
  const code = needsReconcile ? 'JOB_PENDING_RECONCILE' : timedOut ? 'JOB_WAIT_TIMEOUT'
    : stableCode(jobSource?.error?.code, job?.status === 'cancelled' ? 'JOB_CANCELLED' : 'JOB_FAILED');
  return {
    ok, command,
    workId: safeId(operation?.workId ?? result?.work?.id ?? result?.workId ?? jobSource?.workId ?? flags['work-id'], 'wrk_'),
    revision: revisionNumber(operation?.revisionAfter ?? result?.revision ?? result?.work?.revision ?? jobSource?.sourceRevision),
    entityIds, job, needsReconcile, timedOut,
    ...(operation ? { operation } : {}),
    ...(ok ? { data } : { error: {
      kind: 'job', code, fieldPath: null, retryPolicy: retryPolicy(code),
      message: needsReconcile ? 'Manual reconciliation is required for this job.'
        : timedOut ? 'Timed out waiting for the job.' : 'The job stopped before succeeding.',
    } }),
  };
}

export function failureOutput(command, error) {
  const isHttp = error?.name === 'MakucutApiError';
  const isNetwork = error?.name === 'MakucutTransportError';
  const code = isHttp ? stableCode(error.code, 'HTTP_ERROR') : isNetwork ? 'NETWORK_ERROR' : 'CLI_ERROR';
  const context = numericContext(error?.context);
  if (command === 'upload-recording' && error?.status === 413 && error.context?.traceId) {
    context.traceId = error.context.traceId;
  }
  if (isHttp && command === 'generate-subtitles' && error.status === 402 && error.context?.reason === 'asr_quota_exhausted') {
    context.reason = 'asr_quota_exhausted';
  }
  const jobId = safeId(error?.context?.jobId, 'job_');
  if (jobId) context.jobId = jobId;
  return {
    ok: false,
    command: /^[a-z][a-z-]{0,47}$/.test(command) ? command : null,
    workId: null, revision: context.currentRevision ?? null, entityIds: {}, job: null,
    needsReconcile: code === 'JOB_PENDING_RECONCILE', timedOut: false,
    error: {
      kind: isHttp ? 'http' : isNetwork ? 'transport' : 'cli',
      code,
      message: error?.name === 'RecordingLimitError' ? error.message
        : isHttp ? cleanMessage(error.message, 'API request failed.')
        : isNetwork ? 'Unable to reach the Makucut API.' : 'Command failed. Check the options and local files.',
      fieldPath: field(error?.operation?.fieldPath ?? error?.context?.fieldPath ?? error?.context?.field ?? error?.context?.issues?.[0]?.path),
      retryPolicy: retryPolicy(code),
      ...(isHttp ? { httpStatus: error.status } : {}),
      context,
    },
  };
}

export function transferMismatchOutput(command, report) {
  const output = failureOutput(command);
  const bundleId = typeof report.bundleId === 'string' && /^[a-f0-9]{64}$/.test(report.bundleId) ? report.bundleId : null;
  const mismatchedPaths = Array.isArray(report.mismatchedPaths)
    ? report.mismatchedPaths.map(field).filter((path) => path && cleanMessage(path, '') === path)
    : [];
  const missingFiles = Array.isArray(report.missingFiles)
    ? report.missingFiles.map((id) => safeId(id, 'med_')).filter(Boolean)
    : [];
  return {
    ...output,
    workId: safeId(report.workId, 'wrk_'),
    error: {
      ...output.error,
      code: 'TRANSFER_INCONSISTENT',
      message: 'The target work did not match the transfer bundle.',
      context: { consistent: false, complete: report.complete === true, bundleId, mismatchedPaths, missingFiles },
    },
  };
}
