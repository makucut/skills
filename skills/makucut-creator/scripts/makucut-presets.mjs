import { createHash } from 'node:crypto';
const fields = ['look', 'color', 'lighting', 'composition'];
const cameras = ['static', 'zoom_in', 'zoom_out', 'pan_left', 'pan_right'];

export function checkPreset(preset) {
  const config = preset?.config;
  if (typeof preset?.name !== 'string' || !preset.name.trim() || !config?.kind || typeof preset.description !== 'string' || !('cover' in preset))
    throw Error('Provide name, description, cover and config for a complete preset.');
  if (config.kind === 'camera' && config.value?.mode === 'custom' && !cameras.includes(config.value.text))
    throw Error('Invalid camera motion. Choose one of: ' + cameras.join(', ') + '.');
  return preset;
}

function mergeValues(values, current, manual) {
  const merged = { ...values };
  for (const field of manual) {
    if (Object.hasOwn(current, field)) merged[field] = current[field];
    else delete merged[field];
  }
  return merged;
}

function workChange(mv, config, source, replace) {
  const { kind, values, value, field } = config;
  if (kind === 'director' || fields.includes(kind)) {
    const current = mv.direction ?? {
      values: Object.fromEntries(fields.map(f => [f, { mode: 'off' }])), manual: [], source: null,
    };
    if (kind !== 'director') return { op: 'direction', direction: {
      ...current, values: { ...current.values, [kind]: value }, manual: [...new Set([...current.manual, kind])],
    } };
    const manual = replace ? [] : current.manual;
    return { op: 'direction', direction: { source, manual, values: mergeValues(values, current.values, manual) } };
  }
  const current = mv.music;
  const single = kind === 'sound.song' || kind === 'sound.instrumental';
  if (!single && kind !== 'song' && kind !== 'instrumental') throw Error('Unsupported preset kind.');
  if (single) {
    if (!current || kind !== 'sound.' + current.config.kind) throw Error('Apply a matching music combination first.');
    return { op: 'music', music: {
      ...current, manual: [...new Set([...current.manual, field])],
      config: { ...current.config, values: { ...current.config.values, [field]: value } },
    } };
  }
  if (current && current.config.kind !== kind && !replace)
    throw Error('Different music kind. Review the change with --replace-manual before switching.');
  const manual = replace ? [] : current?.manual ?? [];
  return { op: 'music', music: { source, manual, notes: current?.notes ?? '',
    config: { kind, values: mergeValues(values, current?.config.values ?? {}, manual) } } };
}

export async function applyPreset(client, opts) {
  const { library, id, version, workId, revision, shotId, confirm, key, replace, locale } = opts;
  if (!['personal', 'system'].includes(library)) throw Error('Use --library personal or system.');
  // Resolve official cards from the target work's own catalog.
  const target = library === 'system' ? await client.getWork(workId) : null;
  let catalog, card;
  if (library === 'system') {
    const commercial = target.work?.subType === 'commercial' && !target.work.mv;
    catalog = await client.getMvPresets(locale, commercial ? 'visual_led_v1' : 'mv_song_v1');
    const matches = c => c.id === id && c.version === version;
    card = catalog.systemPresets?.find(matches);
    if (!card) {
      const item = catalog.cards?.find(matches);
      if (item && ((fields.includes(item.field) && item.levels?.includes('work')) ||
          (shotId && item.field === 'camera' && item.levels?.includes('shot')))) {
        card = {config: {kind: item.field, value: {mode: 'card', id, version}}};
      }
    }
  } else {
    card = (await client.listPresets()).items?.find(c => c.id === id && c.effectVersion === version);
  }
  if (!card) throw Error('Preset or effect version unavailable. Refresh the library.');
  const source = { library, id, version };
  let config = card.config;
  if (opts.field) {
    const { field } = opts;
    if (!config.values || !Object.hasOwn(config.values, field) || field === 'title')
      throw Error('Select an available visual or sound field from a combination.');
    const value = config.values[field];
    config = config.kind === 'director' ? { kind: field, value } : { kind: 'sound.' + config.kind, field, value };
  }
  if (config.kind === 'camera') {
    if (!shotId || replace) throw Error('Camera requires --shot-id and no --replace-manual.');
    const { work } = target ?? await client.getWork(workId);
    if (work?.id !== workId || work.revision !== revision) throw Error('Refresh the work revision.');
    if (work.subType === 'commercial' && !work.mv) {
      catalog ??= await client.getMvPresets(locale, 'visual_led_v1');
      if (!catalog.modeCards?.camera?.supported || !catalog.modeCards.supportedVisualOps?.includes('shotParams'))
        throw Error('This site does not support commercial shot camera cards.');
      const unit = work.units?.find(u => u.shots.some(s => s.id === shotId));
      const shot = unit?.shots.find(s => s.id === shotId);
      if (!shot) throw Error('Shot not found in this work.');
      const camera = config.value;
      if (camera.mode === 'card') {
        const available = catalog.cards?.some(c => c.field === 'camera' && c.levels?.includes('shot') &&
          c.id === camera.id && c.version === camera.version);
        if (!available || shot.productionMode === 'still') throw Error('Choose an available video camera card for a video shot.');
      }
      const patch = { mvParams: { camera } };
      const preview = { source, workId, revision, unitId:unit.id, shotId, before:shot.mvParams?.camera ?? shot.params.camera, patch };
      const changeDigest = createHash('sha256').update(JSON.stringify(preview)).digest('hex');
      if (!confirm) return { preview:true, ...preview, review:{changeDigest} };
      if (changeDigest !== opts.digest) throw Error('Review the current camera diff and supply its --change-digest.');
      return client.patchShot(workId, unit.id, shotId, revision, patch, key);
    }
    const { document } = await client.exportTable(workId, 'shots');
    if (document.workId !== workId || document.expectedRevision !== revision || document.data.deleteIds.length)
      throw Error('Unexpected work, revision or deletions. Export the shots again.');
    const row = document.data.shots.find(s => s.id === shotId);
    if (!row) throw Error('Shot not found in this work.');
    row.params = { ...row.params, camera: card.config.value };
    const review = await client.preflightTable(workId, document);
    if (!confirm) return { preview: true, source, workId, revision, shotId, review };
    if (!review.canApply || review.issues.length || !review.diff.length || !review.changeDigest ||
        review.changeDigest !== opts.digest) throw Error('Review the current camera diff and supply its --change-digest.');
    return client.applyTable(workId, { document, changeDigest: review.changeDigest, confirmed: true, confirmedDeleteIds: [] }, key);
  }
  if (shotId || opts.digest) throw Error('Only camera presets target a shot.');
  if (replace && !['director', 'song', 'instrumental'].includes(config.kind))
    throw Error('--replace-manual is for combinations only.');
  const response = target ?? await client.getWork(workId);
  const { work } = response;
  const isCommercial = work?.subType === 'commercial' && !work.mv;
  if (work?.id !== workId || work.revision !== revision || (!work.mv && !isCommercial)) {
    throw Error('Refresh the target MV or commercial work and its revision.');
  }
  if (isCommercial && config.kind !== 'director' && !fields.includes(config.kind)) {
    throw Error('Commercial works support director and visual field presets (look, color, lighting, composition) only.');
  }
  if (isCommercial && !Object.hasOwn(response, 'commercialDirection')) {
    throw Error('This site did not return commercialDirection. Check site support before applying the preset.');
  }
  const container = isCommercial ? { direction: response.commercialDirection ?? null } : work.mv;
  const mvChange = workChange(container, config, source, replace);
  if (!confirm) return { preview: true, source, workId, revision, before: container[mvChange.op] ?? null, mvChange };
  return client.patchWork(workId, revision, { mvChange }, key);
}
