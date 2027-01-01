import { createHash } from 'node:crypto';
export const WORKFLOW_COMMANDS = Object.freeze([
  'generate-ideas', 'generate-outline', 'build-assets', 'generate-subtitles',
  'generate-music', 'split-shots', 'render-shot-frames', 'deliver-work',
]);

const WORKFLOW_MODES = new Set(['auto', 'platform', 'local-worker']);
const LOCAL_TEXT_TASKS = {
  'generate-ideas': 'Propose five distinct short-video ideas. Return JSON as {"ideas":[{"title":"","synopsis":"","detail":""}]}.',
  'generate-outline': 'Write or refine a linear short-video outline. Return JSON as {"outline":{"hook":"","progression":"","ending":"","notes":"","fountain":""}}.',
  'split-shots': 'Break the outline or selected unit into shots. Return JSON as {"units":[{"title":"","outline":"","script":"","shots":[{"title":"","startMs":0,"endMs":1000,"visualNotes":"","prompt":""}]}]}.',
  'generate-subtitles': 'Write a concise narration script for this short video. Return JSON as {"scriptText":""}.',
};

function nonempty(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  return value;
}

function validFilePath(filePath) {
  const path = nonempty(filePath, 'filePath');
  if (/^(?:data:|[a-z]+:\/\/)|\0/i.test(path)) throw new Error('Provide a local file path.');
  return path;
}

function assertNoInlineMedia(value) {
  if (Array.isArray(value)) {
    value.forEach(assertNoInlineMedia);
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (/base64|^b64(?:_|$)/i.test(key)) throw new Error('Media uploads require a local filePath.');
      assertNoInlineMedia(entry);
    }
  }
}

function estimate(...values) {
  if (values.length === 0) return 0;
  return values.every((value) => Number.isFinite(value)) ? values.reduce((sum, value) => sum + value, 0) : null;
}

function wrapped(executionMode, result, platformCreditsEstimated = result.platformCreditsEstimated ?? (executionMode === 'platform' ? null : 0)) {
  return { ...result, executionMode, platformCreditsEstimated };
}

function beginBasicText(command, context) {
  return wrapped('local-worker', {
    status: 'needs_local_text',
    promptTier: 'basic',
    outputSchemaVersion: 1,
    basicPrompt: `${LOCAL_TEXT_TASKS[command]}\n\nInput JSON:\n${JSON.stringify(context)}`,
  });
}

function immediateCredits(response) {
  return response.billing?.chargedCredits ?? undefined;
}

function requireList(value, label) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${label} must contain at least one item.`);
  return value;
}

export function createMakucutWorkflows(client, { baseUrl, resolveRevision }) {
  // MCP passes only the signed reference. Never recover it across client sessions.
  let lastFrameQuote;
  async function resolveMode(input, command) {
    const mode = input.executionMode ?? (input.billingMode === 'byok' ? 'local-worker' : 'auto');
    if (!WORKFLOW_MODES.has(mode)) throw new Error('executionMode must be auto, platform, or local-worker.');
    if (input.creativeEngineMode === 'platform_engine') {
      throw new Error('The professional platform Creative Engine is not available yet.');
    }
    if (input.creativeEngineMode !== undefined && input.creativeEngineMode !== 'basic') {
      throw new Error('creativeEngineMode must be basic or platform_engine.');
    }
    if (mode === 'platform') return { mode };
    if (input.billingMode === 'platform') throw new Error('Choose executionMode=platform explicitly.');
    const [account, manifest] = await Promise.all([client.getMembership(), client.getManifest()]);
    const eligible = account?.membership?.isMember === true && account.membership.status === 'active'
      && Number(account.membership.entitlements?.workerConcurrency) > 0;
    if (eligible && ['creator', 'studio'].includes(account.membership.plan) && account.localWorkerAccess?.eligible === true &&
        account.features?.localWorkerEnabled === true) return { ...account, manifest, mode: 'local-worker' };
    if (mode === 'auto' && Object.hasOwn(LOCAL_TEXT_TASKS, command) &&
        !(command === 'generate-subtitles' && ['voice', 'video'].includes(input.payload.source))) {
      return { ...account, mode: 'local-worker', manualOnly: true };
    }
    throw new Error('Local Worker requires an active membership with Worker access on this site. Use manual editing or explicitly choose platform.');
  }

  async function finishJob(response, { poll, workId }, local = false) {
    const job = response?.job;
    if (typeof job?.id !== 'string') throw new Error('Makucut did not return a job ID.');
    const platformCreditsEstimated = local ? 0 : job.billing?.reservedCredits ?? null;
    if (job.status === 'succeeded') return { job, status: job.status, platformCreditsEstimated };
    if (poll === false) return { job, status: job.status, platformCreditsEstimated };
    const waited = local
      ? await client.waitLocalWorkerJob(workId, job.id, poll)
      : await client.waitJob(job.id, poll);
    return { ...waited, platformCreditsEstimated };
  }

  async function localJob(input, type, payload) {
    const key = createHash('sha256').update(JSON.stringify([input.workId, type, payload,
      input.requestId ?? input.revision ?? null, input.payload.prompt ?? null])).digest('hex');
    const queued = await client.createLocalWorkerJob(input.workId, type, payload, 'local_' + key);
    return finishJob(queued, input, true);
  }

  async function getWork(workId) {
    const { work } = await client.getWork(workId);
    if (!work || !Number.isInteger(work.revision)) throw new Error('Makucut did not return a work revision.');
    return work;
  }

  const commands = {
    async 'generate-ideas'(input, { mode }) {
      const { payload, localResult } = input;
      if (mode === 'platform') {
        const result = await client.generateIdeas({ ...payload, billingMode: 'platform' });
        return wrapped(mode, result, immediateCredits(result));
      }
      if (!localResult) return beginBasicText('generate-ideas', { prompt: payload.prompt, genre: payload.genre });
      const ideas = requireList(localResult.ideas, 'ideas').map(({ title, synopsis, detail }) => ({
        title: nonempty(title, 'title'),
        synopsis: nonempty(synopsis, 'synopsis'),
        detail: nonempty(detail, 'detail'),
      }));
      return wrapped(mode, { ideas, count: ideas.length, status: 'succeeded' });
    },

    async 'generate-outline'(input, { mode }) {
      const { workId, payload, localResult } = input;
      if (mode === 'platform') {
        const revision = await resolveRevision(workId, input.revision);
        const result = await client.refineOutline(workId, revision, { ...payload, billingMode: 'platform' });
        return wrapped(mode, result, immediateCredits(result));
      }
      const work = await getWork(workId);
      if (!localResult) return beginBasicText('generate-outline', {
        title: work.title, outline: work.outline, instruction: payload.instruction,
      });
      const outline = localResult.outline;
      const cleanOutline = Object.fromEntries(['hook', 'progression', 'ending', 'notes', 'fountain']
        .filter((field) => typeof outline?.[field] === 'string').map((field) => [field, outline[field]]));
      if (!Object.values(cleanOutline).some((value) => value.trim())) throw new Error('outline must contain text.');
      return wrapped(mode, await client.patchWork(workId, input.revision ?? work.revision, { outline: cleanOutline }));
    },

    async 'build-assets'(input, { mode }) {
      const { workId, payload } = input;
      let revision = await resolveRevision(workId, input.revision);
      const assets = [];
      const generatedIds = [];
      const route = payload.direction;
      if (route !== undefined) {
        if (mode !== 'local-worker' || payload.generate === false ||
            !/^wtk_[A-Za-z0-9_-]{8,32}$/.test(route?.workerId ?? '') ||
            !['dashscope', 'token-plan', 'tokenhub', 'fake'].includes(route.channel) ||
            typeof route.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(route.model) ||
            Object.keys(route).some(k => !['workerId', 'channel', 'model'].includes(k))) {
          throw new Error('Local image direction requires only the public workerId, channel and model.');
        }
        const oneNew = payload.assets?.length === 1 && !payload.assetIds?.length &&
          !payload.assets[0].filePath && payload.assets[0].kind !== 'sfx';
        if (!oneNew && (payload.assets?.length || payload.assetIds?.length !== 1)) {
          throw new Error('Choose one directed asset per revision.');
        }
      }
      for (const entry of payload.assets ?? []) {
        const { filePath, role, ...asset } = entry;
        if (filePath !== undefined) validFilePath(filePath);
        const created = await client.createAsset(workId, revision, asset);
        revision = created.revision;
        if (filePath) {
          const uploaded = await client.uploadAssetFile(workId, created.asset.id, filePath, { revision, role, kind: asset.kind });
          revision = uploaded.revision;
          assets.push(uploaded.asset ?? created.asset);
        } else {
          assets.push(created.asset);
          if (asset.kind !== 'sfx') generatedIds.push(created.asset.id);
        }
      }
      const assetIds = payload.assetIds ?? generatedIds;
      if (payload.generate === false || (assets.length > 0 && assetIds.length === 0)) return wrapped('direct', { assets, revision });
      if (mode === 'platform') {
        const { scope, quote } = payload;
        const queued = await client.generateAssetsBatch(workId, revision, { assetIds, scope, quote, billingMode: 'platform' });
        return wrapped(mode, { assets, ...await finishJob(queued, input) });
      }
      const work = await getWork(workId);
      const targets = work.assets.filter((asset) =>
        asset.kind !== 'sfx' && (assetIds.length ? assetIds.includes(asset.id) : payload.scope === 'all' || !asset.files?.length));
      if (route && (work.revision !== revision || targets.length !== 1)) {
        throw new Error('Check the asset and latest revision before directed image generation.');
      }
      const jobs = [];
      for (const asset of targets) {
        const outcome = await localJob(input, 'asset_image', {
          assetId: asset.id,
          ...(route ? { direction: { ...route, revision, platformCredits: 0 } } : {}),
        });
        jobs.push(outcome);
        if (outcome.status !== 'succeeded') break;
      }
      return wrapped(mode, { assets, jobs });
    },

    async 'generate-subtitles'(input, { mode, manifest }) {
      const { workId, payload, localResult } = input;
      const source = payload.source ?? 'outline';
      if (mode === 'local-worker') {
        if (source === 'voice' && !payload.preserveScriptText) {
          const maxBytes = manifest?.limits?.localWorkerAsrMaxInputBytes;
          const maxDurationMs = manifest?.limits?.localWorkerAsrMaxDurationMs;
          const hasByteLimit = Number.isSafeInteger(maxBytes) && maxBytes > 0;
          const hasDurationLimit = Number.isSafeInteger(maxDurationMs) && maxDurationMs > 0;
          if (hasByteLimit || hasDurationLimit) {
            const work = await getWork(workId);
            const voice = work.audioMaster?.voice;
            const actualBytes = voice?.file?.byteSize;
            const actualDurationMs = voice?.durationMs;
            const reasons = [];
            if (hasByteLimit && Number.isSafeInteger(actualBytes) && actualBytes > maxBytes) {
              reasons.push(`size ${actualBytes} B exceeds limit ${maxBytes} B`);
            }
            if (hasDurationLimit && Number.isSafeInteger(actualDurationMs) && actualDurationMs > maxDurationMs) {
              reasons.push(`duration ${actualDurationMs} ms exceeds limit ${maxDurationMs} ms`);
            }
            if (reasons.length > 0) {
              const uploadMax = manifest?.limits?.audioMaxBytes;
              const uploadNote = Number.isSafeInteger(uploadMax) ? ` (separate from track upload limit ${uploadMax} B)` : '';
              throw new Error(`Local Worker ASR input rejected before dispatch: ${reasons.join('; ')}${uploadNote}. Do not replace or compress the master track; use external SRT instead (compare-srt if available, or preflight-srt / save-srt --save-draft).`);
            }
          }
          return wrapped(mode, await localJob(input, 'subtitles', {}));
        }
        if (source === 'video') {
          throw new Error('Video subtitle transcription requires explicit platform execution (--execution-mode platform with confirmPlatform:true).');
        }
        if (source === 'voice') {
          throw new Error('Local Worker subtitles cannot preserve finalized scriptText yet and would overwrite script/cues. Use external SRT (compare-srt if available, or export-srt + preflight-srt / save-srt on unconfirmed drafts), or use --execution-mode platform with confirmPlatform:true to keep scriptText only.');
        }
        const work = await getWork(workId);
        const scriptText = localResult?.scriptText ?? payload.scriptText
          ?? (source === 'script' ? work.audioMaster?.subtitles?.scriptText : undefined);
        if (!scriptText?.trim()) return beginBasicText('generate-subtitles', { outline: work.outline, language: payload.language });
        const saved = await client.patchWork(workId, input.revision ?? work.revision, {
          audioMaster: { subtitles: { scriptText, enabled: true } },
        });
        return wrapped(mode, await client.generateSubtitles(workId, saved.revision ?? saved.work?.revision, { source: 'script', language: payload.language }));
      }
      const revision = await resolveRevision(workId, input.revision);
      const requestPayload = { ...payload, source, billingMode: 'platform' };
      if (source === 'voice' && requestPayload.preserveScriptText === undefined && requestPayload.overwriteScriptText !== true) {
        const work = await getWork(workId);
        if (work.audioMaster?.subtitles?.scriptText?.trim()) {
          requestPayload.preserveScriptText = true;
        }
      }
      const queued = await client.generateSubtitles(workId, revision, requestPayload);
      return queued.job
        ? wrapped(mode, await finishJob(queued, input))
        : wrapped(mode, queued, immediateCredits(queued));
    },

    async 'generate-music'(input, account) {
      const { workId, payload } = input;
      const revision = await resolveRevision(workId, input.revision);
      const kind = payload.kind ?? 'bgm';
      if (!['song', 'bgm'].includes(kind)) throw new Error('Music kind must be song or bgm.');
      if (payload.filePath !== undefined) return wrapped('direct', await client.uploadAudioFile(
        workId, validFilePath(payload.filePath), { kind: kind === 'song' ? 'voice' : 'bgm', revision },
      ));
      if (account.mode === 'local-worker') {
        if (kind === 'song') throw new Error('Local music targets BGM. Upload the MV song with upload-audio --kind voice.');
        if (account.features?.localWorkerMusicEnabled !== true) {
          throw new Error('Upload music generated on your device with filePath, or explicitly select platform mode.');
        }
        if (payload.prompt) await client.patchWork(workId, revision, { audioMaster: { bgm: { prompt: payload.prompt } } });
        return wrapped(account.mode, await localJob(input, 'music', { target: 'music' }));
      }
      const queued = await client.generateAudio(workId, revision, {
        ...payload, kind, billingMode: 'platform',
        ...(kind === 'song' ? { confirmPlatform: input.confirmPlatform } : {}),
      });
      return wrapped(account.mode, await finishJob(queued, input));
    },

    async 'split-shots'(input, { mode }) {
      const { workId, unitId, payload, localResult } = input;
      let work = await getWork(workId);
      let revision = input.revision ?? work.revision;
      if (unitId && !work.units.some((unit) => unit.id === unitId)) throw new Error('The selected unit does not exist.');
      if (mode === 'local-worker') {
        if (!localResult) return beginBasicText('split-shots', {
          outline: work.outline,
          unit: work.units.find((unit) => unit.id === unitId)?.outline,
          instruction: payload.instruction,
        });
        const units = requireList(localResult.units, 'units');
        if (unitId && units.length !== 1) throw new Error('Return one unit when a unitId is selected.');
        const shots = [];
        for (const unit of units) {
          let target = unitId;
          if (!target) {
            const created = await client.createUnit(workId, revision, { title: unit.title, outline: unit.outline, script: unit.script });
            target = created.unit.id;
            revision = created.revision;
          }
          for (const shot of requireList(unit.shots, 'shots')) {
            const created = await client.createShot(workId, target, revision, shot);
            revision = created.revision;
            shots.push(created.shot);
          }
        }
        return wrapped(mode, { shots, revision });
      }
      const jobs = [];
      const credits = [];
      if (work.units.length === 0) {
        const split = await client.splitUnits(workId, revision, {
          targetUnitCount: payload.targetUnitCount, quote: payload.unitsQuote, billingMode: 'platform',
        });
        credits.push(immediateCredits(split));
        work = await getWork(workId);
        revision = work.revision;
      }
      const targets = work.units.filter((unit) => !unitId || unit.id === unitId);
      for (const unit of targets) {
        const queued = await client.generateShots(workId, unit.id, revision, {
          mode: 'storyboard_only', scope: payload.scope, instruction: payload.instruction,
          quote: payload.quotes?.[unit.id], billingMode: 'platform',
        });
        const outcome = await finishJob(queued, input);
        jobs.push(outcome);
        credits.push(outcome.platformCreditsEstimated);
        if (outcome.status !== 'succeeded') break;
        revision = (await getWork(workId)).revision;
      }
      return wrapped(mode, { jobs, revision }, estimate(...credits));
    },

    async 'render-shot-frames'(input, { mode }) {
      const { workId, unitId, payload } = input;
      const work = await getWork(workId);
      let revision = input.revision ?? work.revision;
      const units = work.units.filter((unit) => !unitId || unit.id === unitId);
      if (unitId && units.length === 0) throw new Error('The selected unit does not exist.');
      const jobs = [];
      const selected = payload.shotIds && new Set(payload.shotIds);
      if (selected) {
        // Validate every target across units before submitting the first job.
        const remaining = new Set(selected);
        for (const unit of units) {
          for (const shot of unit.shots) {
            if (selected.has(shot.id) && !remaining.delete(shot.id)) throw new Error('Ambiguous shotIds.');
          }
        }
        if (remaining.size) throw new Error('Unknown shotIds in the selected units.');
      }
      const roles = payload.frameRole !== undefined ? [payload.frameRole] : ['start', 'end'];
      if (roles.some((role) => role !== 'start' && role !== 'end')) throw new Error('frameRole must be start or end.');
      if (mode === 'platform') {
        if (units.length !== 1 || roles.length !== 1) throw new Error('Choose one unitId and one frameRole per platform confirmation.');
        const unit = units[0];
        const frameRole = roles[0];
        const scope = payload.scope ?? 'missing';
        if (!['missing', 'stale_and_missing', 'all'].includes(scope)) throw new Error('Invalid frame scope.');
        if (work.revision !== revision) throw new Error('REVISION_CONFLICT: review the current work and confirm again.');
        const shots = unit.shots.filter(s => !selected || selected.has(s.id));
        const targets = shots.map(s => {
          const media = s.referenceFrame?.[frameRole === 'start' ? 'startFrame' : 'endFrame'];
          const ready = frameRole === 'start' && s.renderedInputHash != null && s.renderedInputHash === s.inputHash && !s.stale;
          const skip = Boolean(media && (scope === 'missing' || (scope === 'stale_and_missing' && ready)));
          const sketch = s.compositionSketches?.[frameRole + 'Frame'];
          const digest = sketch?.mimeType?.startsWith('image/') && sketch.sha256;
          return [s.id, s.inputHash, skip, ...(digest ? [digest] : [])];
        });
        const shotIds = shots.map(s => s.id);
        const pending = targets.filter(t => !t[2]).map(t => t[0]);
        const count = pending.length;
        if (!count) return wrapped(mode, { status: 'nothing_to_generate', count, jobs: [] }, 0);
        const frameScope = { revision, unitId: unit.id, scope, shotIds, frameRole };
        // Match the server's canonical key order. Only the server verifies the HMAC.
        const hash = createHash('sha256').update(JSON.stringify({
          frameRole, revision, scope, targets, unitId: unit.id, workId,
        })).digest('hex');
        const confirmed = input.confirmPlatform === true;
        if (!confirmed && input.expectedCount !== undefined && input.expectedCount !== count) {
          throw new Error('Review the uncached frame count before quoting.');
        }
        const response = confirmed ? null : await client.quote({ workId, capability: 'shot_frame', mode, count, frameScope })
          .catch(async error => {
            if (error.code === 'REVISION_CONFLICT') await getWork(workId);
            throw error;
          });
        const ref = payload.quotes?.[unit.id]?.[frameRole];
        const known = lastFrameQuote && ref?.quoteId === lastFrameQuote.quoteId &&
          ref.signature === lastFrameQuote.signature ? lastFrameQuote : undefined;
        const quote = confirmed ? payload.quote ?? (ref?.frameScopeHash ? ref : known) : response.quote;
        if (!quote || quote.frameScopeHash !== hash || quote.mode !== mode || quote.capability !== 'shot_frame' ||
            quote.count !== count || !Number.isSafeInteger(quote.finalCredits) || quote.finalCredits < 0 ||
            typeof quote.quoteId !== 'string' || !quote.quoteId.trim() || typeof quote.signature !== 'string' ||
            !quote.signature.trim() || !(Date.parse(quote.expiresAt) > Date.now())) {
          throw new Error('QUOTE_INVALID: request a new frame quote and confirm it.');
        }
        if (!confirmed) lastFrameQuote = { ...quote };
        if (!confirmed) return wrapped(mode, { ...response, status: 'needs_platform_confirmation', workId,
          requiredConfirm: 'confirmPlatform: true',
          frameScope, pending, count, finalCredits: quote.finalCredits }, quote.finalCredits);
        if (input.revision === undefined) throw new Error('Provide the confirmed revision.');
        const key = 'frames_' + createHash('sha256').update(JSON.stringify([quote.quoteId, hash])).digest('hex');
        let queued;
        try {
          queued = await client.generateShots(workId, unit.id, revision, {
            mode: 'frames_only', frameRole, shotIds, scope, billingMode: mode,
            quote: { quoteId: quote.quoteId, signature: quote.signature },
            ...(payload.instruction ? { instruction: payload.instruction } : {}),
          }, key);
        } catch (error) {
          if (error.code === 'REVISION_CONFLICT') await getWork(workId);
          throw error;
        }
        if (input.rawJob) return queued;
        const outcome = await finishJob(queued, input);
        if (outcome.status === 'succeeded') revision = (await getWork(workId)).revision;
        return wrapped(mode, { jobs: [outcome], revision, replayed: queued.replayed }, outcome.platformCreditsEstimated);
      }
      const failed = [];
      for (const unit of units) {
        const shots = unit.shots.filter((shot) => !selected || selected.has(shot.id));
        if (!shots.length) continue;
        for (const role of roles) {
          for (const shot of shots) {
            const media = shot.referenceFrame?.[role === 'start' ? 'startFrame' : 'endFrame'];
            if (media && payload.scope !== 'all' && !(payload.scope === 'stale_and_missing' && shot.stale)) continue;
            const jobType = role === 'start' ? 'shot_first_frame' : 'shot_last_frame';
            let outcome;
            try {
              outcome = await localJob(input, jobType, { unitId: unit.id, shotId: shot.id });
            } catch (error) {
              if (jobs.length === 0) throw error;
              failed.push({
                unitId: unit.id, shotId: shot.id, frameRole: role, type: jobType,
                status: 'failed', code: error?.code ?? null,
                message: error instanceof Error ? error.message : String(error),
              });
              return wrapped(mode, { jobs, failed, revision });
            }
            jobs.push(outcome);
            if (input.poll === false) {
              if (outcome.status === 'failed' || outcome.status === 'cancelled' || outcome.status === 'pending_reconcile') {
                failed.push({
                  unitId: unit.id, shotId: shot.id, frameRole: role, type: jobType,
                  jobId: outcome.job?.id ?? null, status: outcome.status,
                  error: outcome.job?.error ?? null,
                });
                return wrapped(mode, { jobs, failed, revision });
              }
              continue;
            }
            if (outcome.status !== 'succeeded') return wrapped(mode, { jobs });
          }
        }
      }
      return wrapped(mode, { jobs, revision }, estimate(...jobs.map((job) => job.platformCreditsEstimated)));
    },

    async 'deliver-work'(input) {
      const { workId, payload } = input;
      const work = await getWork(workId);
      const revision = input.revision ?? work.revision;
      const { includeRawAudio, includeSubtitles } = payload;
      const exported = await client.exportVideoPack(workId, revision, { includeRawAudio, includeSubtitles });
      const outcome = await finishJob(exported, input);
      const workUrl = new URL(`/studio/works/${encodeURIComponent(workId)}`, baseUrl);
      const candidate = outcome.status === 'succeeded' && payload.submitCandidate === true
        ? await client.submitCandidate(workId, revision, payload.candidate)
        : undefined;
      return wrapped('direct', {
        ...outcome, workId, revision, studioUrl: workUrl.href,
        previewUrl: candidate?.release?.previewUrl ?? new URL(`${workUrl.pathname}/preview?scope=full`, baseUrl).href,
        downloadUrl: outcome.status === 'succeeded'
          ? new URL(`/api/v1/works/${encodeURIComponent(workId)}/export/video-pack/${encodeURIComponent(exported.job.id)}/download`, baseUrl).href
          : null,
      }, 0);
    },
  };

  return Object.freeze(Object.fromEntries(WORKFLOW_COMMANDS.map((command) => [command, async (options = {}) => {
    if ((command === 'split-shots' || command === 'render-shot-frames') && options.unitId !== undefined) {
      nonempty(options.unitId, 'unitId');
    }
    if (command === 'render-shot-frames') {
      const data = options.payload;
      if (data !== undefined && (!data || typeof data !== 'object' || Array.isArray(data))) {
        throw new Error('Provide an object with optional shotIds.');
      }
      if (data && ['shotId', 'unitId', 'unitIds'].some(key => Object.hasOwn(data, key))) {
        throw new Error('Use the unitId option and payload.shotIds for frame selection.');
      }
      if (data && Object.hasOwn(data, 'shotIds')) {
        const ids = requireList(data.shotIds, 'shotIds');
        for (const id of ids) nonempty(id, 'shotIds');
        if (new Set(ids).size !== ids.length) throw new Error('Duplicate shotIds.');
      }
    }
    const { confirmPlatform, requestId, ...payload } = options.payload ?? {};
    const input = { ...options, payload, confirmPlatform: options.confirmPlatform ?? confirmPlatform,
      requestId: options.requestId ?? requestId };
    assertNoInlineMedia(input.payload);
    if (command !== 'generate-ideas') nonempty(input.workId, 'workId');
    const fileOnly = command === 'generate-music' && input.payload.filePath !== undefined;
    const delivery = command === 'deliver-work';
    const manualAssets = command === 'build-assets' && (payload.generate === false ||
      (payload.assets?.length && !payload.assetIds?.length && payload.assets.every(asset => asset.filePath)));
    const manualScript = command === 'generate-subtitles' && payload.source === 'script' && payload.scriptText;
    const returned = input.localResult && Object.hasOwn(LOCAL_TEXT_TASKS, command);
    if (returned && command === 'generate-subtitles' && ['voice', 'video'].includes(payload.source)) {
      throw new Error('Text results cannot start transcription.');
    }
    if (returned && command !== 'generate-ideas') {
      const current = await getWork(input.workId);
      if (!Number.isInteger(input.revision) || current.revision !== input.revision) {
        if (command === 'generate-outline' && Number.isInteger(input.revision) &&
            current.revision === input.revision + 1 && Object.keys(input.localResult.outline ?? {}).length &&
            Object.entries(input.localResult.outline).every(([key, value]) => current.outline?.[key] === value)) {
          return wrapped('direct', { revision: current.revision, alreadyPresent: true });
        }
        throw new Error('REVISION_CONFLICT: preserve localResult and inspect the original work before applying.');
      }
    }
    const direct = fileOnly || delivery || manualAssets || manualScript || returned;
    const account = direct ? { mode: 'local-worker' } : await resolveMode(input, command);
    if (command === 'render-shot-frames') input.confirmPlatform = options.confirmPlatform ?? confirmPlatform;
    else if (account.mode === 'platform' && (options.confirmPlatform ?? confirmPlatform) !== true) {
      if (command === 'generate-subtitles' && payload.source === 'voice') {
        return wrapped('platform', {
          status: 'needs_platform_confirmation',
          command,
          requiredConfirm: 'confirmPlatform: true',
          message: '本次转写不扣平台积分，将消耗 1 次累计 ASR 额度。确认后请在原 JSON 中设置 confirmPlatform: true 并保留其他参数。',
        }, 0);
      }
      return wrapped('platform', { status: 'needs_platform_confirmation', command,
        requiredConfirm: 'confirmPlatform: true' }, null);
    }
    if (account.mode === 'local-worker' && !direct && input.workId) {
      input.revision ??= await resolveRevision(input.workId, input.revision);
    }
    const result = await commands[command](input, account);
    if (result.status === 'needs_local_text') {
      if (account.manualOnly) return wrapped('direct', {
        status: 'needs_manual_text', prompt: result.basicPrompt, revision: input.revision, workId: input.workId,
      });
      return { ...result, subject: account.membership?.userId, workId: input.workId, revision: input.revision };
    }
    return result;
  }])));
}
