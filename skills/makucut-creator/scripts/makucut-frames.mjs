import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const hash = data => createHash('sha256').update(data).digest('hex');
const json = data => JSON.stringify(data, null, 2) + '\n';
const save = (path, data) => writeFile(path, data, { flag: 'wx', mode: 0o600 });
const load = async file => JSON.parse(await readFile(file, 'utf8'));
const check = (ok, message) => { if (!ok) throw new Error(message); };
const string = value => typeof value === 'string' && value.trim().length > 0;
const ordered = list => [...list].sort((a, b) => a.order - b.order);

function sameRevision(data, work, where) {
  check(data.workId === work.id && data.revision === work.revision,
    where + ': work or revision changed. Read the work again.');
}

async function collect(client, flags, dir, expectedJob = null) {
  const id = flags['work-id'], unitId = flags['unit-id'], shotId = flags['shot-id'];
  const frame = flags.frame ?? 'both';
  for (const key of ['unit-id','shot-id','route-id']) {
    if (Object.hasOwn(flags,key)) check(string(flags[key]), 'Missing --' + key);
  }
  check(string(id) && ['both','start','end'].includes(frame), 'Provide --work-id and --frame start|end|both');
  const { work } = await client.getWork(id);
  check(work.id === id && Number.isSafeInteger(work.revision), 'Missing work revision');
  if (flags.revision !== undefined) check(String(work.revision) === flags.revision, 'Stale --revision');
  const mv = work.subType === 'mv' || work.pipelineBinding?.pipelineId === 'mv_song_v1';
  check(mv || work.subType === 'commercial', 'Only MV and commercial works are supported');
  const shots = ordered(work.units).flatMap(unit => ordered(unit.shots).map(shot => ({unit, shot})))
    .map((row, i) => ({...row, number: i+1}))
    .filter(({unit, shot}) => (!unitId || unit.id === unitId) && (!shotId || shot.id === shotId));
  check(shots.length && (!shotId || shots.length === 1), 'No matching shot');
  const jobs = [], skipped = [], files = new Map();
  for (const role of frame === 'both' ? ['start','end'] : [frame]) {
    const stage = mv ? (role === 'start' ? 'firstFrame' : 'lastFrame') : 'frame_' + role;
    const allowed = shots.filter(({shot}) => {
      if (role !== 'end') return true;
      if (shot.productionMode !== 'still' && shot.framePrompts?.motionType !== 'static') {
        check(shot.framePrompts?.motionType === 'action' && string(shot.framePrompts.endFrame),
          shot.id + ': missing action end frame');
        return true;
      }
      skipped.push({shotId:shot.id, role, reason:shot.productionMode === 'still' ? 'still' : 'static'});
      return false;
    });
    if (!allowed.length) continue;
    // Mixed batches cannot compile lastFrame on a static shot.
    const batch = allowed.length === shots.length
      ? await client.getReferencePrompts(id, {stage, unitId, shotId}) : null;
    for (const {unit, shot, number} of allowed) {
      const data = batch ?? await client.getReferencePrompts(id, {stage,unitId:unit.id,shotId:shot.id});
      sameRevision(data, work, stage);
      check(data.supported && data.stage === stage, data.reason || stage + ' unavailable');
      const key = shot.id + '-' + role + 'Frame';
      const matches = data.targets.filter(t => t.unitId === unit.id && t.shotId === shot.id);
      const t = matches[0];
      check(matches.length === 1 && string(t.prompt), key + ': missing or ambiguous platform prompt');
      const preview = await client.getFrameReferences(id, shot.id, unit.id, role, flags['route-id']);
      sameRevision(preview, work, key);
      check(preview.shotId === shot.id && preview.unitId === unit.id && !preview.invalidRefs.length &&
        !preview.disabledReasons.length && !t.referencePolicy?.overLimit,
        key + ': invalid references ' + JSON.stringify([...preview.invalidRefs,...preview.disabledReasons]));
      check(t.references.length === preview.references.length &&
        t.references.every((ref,i) => ref.fileId === preview.references[i].fileId),
        key + ': preview and prompt reference order differ');
      const references = [];
      for (const [i, ref] of preview.references.entries()) {
        const fileId = ref.fileId;
        check(/^med_[A-Za-z0-9_-]+$/.test(fileId), key + ': invalid media ID');
        if (!files.has(fileId)) {
          const {bytes, contentType} = await client.downloadMedia(id, fileId);
          const type = contentType?.split(';')[0] || ref.mimeType;
          const ext = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[type];
          check(ext && bytes.length && type === ref.mimeType, key + ': invalid media ' + fileId);
          const path = fileId + '.' + ext;
          if (dir) await save(join(dir,path), bytes);
          files.set(fileId, {id:fileId, path, mimeType:type, sha256:hash(bytes)});
        }
        references.push({...files.get(fileId), fileId, order:i+1, refTag:ref.refTag, kind:ref.kind,
          purpose:ref.purpose, assetId:ref.assetId, version:t.references[i].version ?? null, view:ref.view});
      }
      const input = {workId:id, unitId:unit.id, shotId:shot.id, stage, aspectRatio:work.aspectRatio,
        prompt:t.prompt, references, provenance:t.provenance, routeId:flags['route-id'] ?? null};
      jobs.push({...input, key, number, frame:role+'Frame', revision:work.revision,
        startMs:shot.startMs, endMs:shot.endMs, effectiveSettings:t.effectiveSettings,
        inputDigest:hash(json(input))});
    }
  }
  check(jobs.length, 'No applicable frames. Still shots only support start.');
  jobs.sort((a,b) => a.number-b.number);
  const last = (await client.getWork(id)).work;
  sameRevision({workId:last.id, revision:last.revision}, work, 'export');
  const scope = {frame, unitId, shotId, routeId:flags['route-id']};
  const manifest = {scope, format:'makucut.frames.v1', workId:id, revision:work.revision, workType:mv?'mv':'commercial',
    count:jobs.length, skipped, jobsSha256:hash(json(jobs))};
  if (expectedJob) {
    check(jobs.length === 1 && jobs[0].inputDigest === expectedJob.inputDigest,
      'Selected frame inputs changed. Export again.');
  }
  if (!dir) return manifest;
  await save(join(dir,'jobs.json'), json(jobs));
  await save(join(dir,'manifest.json'), json(manifest));
  return manifest;
}

export async function prepareFrames(client, flags) {
  check(string(flags.out), 'Provide --out NEW_DIRECTORY');
  check(!flags.execute && !flags.profile, 'Preparation never executes a profile');
  const dir = resolve(flags.out);
  await mkdir(dir, {mode:0o700});
  try { return {...await collect(client, flags, dir), directory:dir}; }
  catch (error) { await rm(dir,{recursive:true, force:true}); throw error; }
}

async function verify(dir) {
  const manifest = await load(join(dir,'manifest.json'));
  const bytes = await readFile(join(dir,'jobs.json'));
  check(manifest.format === 'makucut.frames.v1' && hash(bytes) === manifest.jobsSha256, 'jobs.json changed');
  const jobs = JSON.parse(bytes);
  check(jobs.length && jobs.length === manifest.count, 'Incomplete jobs');
  for (const job of jobs) {
    sameRevision(job, {id:manifest.workId, revision:manifest.revision}, job.key);
    for (const ref of job.references) {
      check(/^med_[\w-]+\.(png|jpg|webp)$/.test(ref.path) &&
        hash(await readFile(join(dir,ref.path))) === ref.sha256, job.key + ': changed ' + ref.path);
    }
  }
  return {manifest,jobs};
}

export async function checkFrames(client, flags) {
  check(string(flags.pack), 'Provide --pack DIRECTORY');
  const dir = resolve(flags.pack);
  const {manifest,jobs} = await verify(dir);
  if (!flags.profile && !flags.execute) return {...manifest, verified:'offline'};
  check(string(flags.profile), 'Provide your trusted local --profile JSON');
  const profile = await load(resolve(flags.profile));
  check(Array.isArray(profile.command) && profile.command.length && profile.command.every(string) &&
    Number.isSafeInteger(profile.maxReferences) && profile.maxReferences >= 0 && Array.isArray(profile.frames),
    'Profile requires command array, frames and maxReferences');
  for (const job of jobs) {
    check(profile.frames.includes(job.frame) && job.references.length <= profile.maxReferences,
      job.key + ': unsupported frame or reference count ' + job.references.length);
  }
  if (flags.execute === undefined) return {...manifest, verified:'offline-profile'};
  check(flags.execute === true, 'Use standalone --execute only after approval');
  // Local hashes detect accidents. Before handing inputs to a tool, compare to the platform itself.
  const scope = manifest.scope;
  const fresh = await collect(client, {
    'work-id':manifest.workId, revision:String(manifest.revision), frame:scope.frame,
    ...(scope.unitId && {'unit-id':scope.unitId}), ...(scope.shotId && {'shot-id':scope.shotId}),
    ...(scope.routeId && {'route-id':scope.routeId}),
  }, null);
  check(fresh.jobsSha256 === manifest.jobsSha256, 'Platform inputs changed. Export again.');
  check((await verify(dir)).manifest.jobsSha256 === fresh.jobsSha256, 'Inputs changed during check');
  const [command,...args] = profile.command;
  const receipt = {workId:manifest.workId, revision:manifest.revision, jobsSha256:manifest.jobsSha256, profileDigest:hash(json(profile))};
  await save(join(dir,'started.json'), json(receipt));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MAKUCUT_')));
  try {
    await promisify(execFile)(command, [...args,'jobs.json','results.json'], {cwd:dir,env});
  } catch { throw new Error('Profile failed. Check local execution before any retry.'); }
  const after = await verify(dir);
  check(after.manifest.jobsSha256 === manifest.jobsSha256, 'Inputs changed during execution');
  const results = await load(join(dir,'results.json'));
  check(Array.isArray(results) && results.length === jobs.length, 'Incomplete results');
  const outputs = [];
  for (const job of jobs) {
    const row = results.find(item => item.key === job.key);
    check(row?.status === 'success' && string(row.file), job.key + ': missing successful output');
    outputs.push(await recordOutput(job,resolve(dir,row.file)));
  }
  await save(join(dir,'receipt.json'), json({...receipt,outputs}));
  return {...manifest, receipt:join(dir,'receipt.json'), uploaded:false};
}

async function recordOutput(job,path) {
  const bytes = await readFile(path);
  check(bytes.length && /\.(png|webp|jpe?g)$/i.test(path), job.key + ': expected image file');
  return {key:job.key, inputDigest:job.inputDigest, path, sha256:hash(bytes)};
}

// Manual images, model-native outputs and adapter files use the existing upload API.
export async function uploadFrame(client, flags) {
  check(string(flags.pack) && string(flags.key), 'Provide --pack and --key');
  check(!['work-id','unit-id','shot-id','slot','execute','profile'].some(k=>Object.hasOwn(flags,k)),
    'Do not override the selected job');
  const dir = resolve(flags.pack);
  const {manifest,jobs} = await verify(dir);
  const job = jobs.find(j => j.key === flags.key);
  check(job && job.key === job.shotId+'-'+job.frame && ['startFrame','endFrame'].includes(job.frame),
    'Unknown frame key');
  const manual = Object.hasOwn(flags,'file');
  let output;
  if (manual) {
    check(string(flags.file),'Provide --file IMAGE');
    output = await recordOutput(job,resolve(flags.file));
  } else {
    const receipt = await load(join(dir,'receipt.json'));
    const row = receipt.outputs.find(x => x.key === job.key);
    check(receipt.jobsSha256 === manifest.jobsSha256 && row?.inputDigest === job.inputDigest,
      'Missing matching result. Use --file for a manual image.');
    output = await recordOutput(job,row.path);
    check(output.sha256 === row.sha256,'Result file changed');
  }
  const revision = flags.revision ?? String(manifest.revision);
  const {workId,unitId,shotId,frame} = job;
  await collect(client, {'work-id':workId,'unit-id':unitId,'shot-id':shotId,
    frame:frame==='startFrame'?'start':'end',revision,...(job.routeId && {'route-id':job.routeId})},null,job);
  const slot = frame==='startFrame'?'referenceFrame':'endFrame';
  const result = await client.uploadShotMedia(workId,unitId,shotId,output.path,
    {revision:Number(revision),slot,expectedSha256:output.sha256});
  const {work} = await client.getWork(workId);
  const shot = work.units.find(u=>u.id===unitId)?.shots.find(s=>s.id===shotId);
  check(result.file?.fileId && shot?.referenceFrame?.[frame]?.fileId === result.file.fileId,
    'Upload returned but readback differs. Inspect the work before any retry.');
  const record = {...output,source:manual?'manual':'adapter',workId,unitId,shotId,frame,
    revision:result.revision,fileId:result.file.fileId};
  const recordPath = join(dir,'uploaded-'+result.revision+'.json');
  try { await save(recordPath,json(record)); }
  catch { return {...result,verified:true,warning:'Uploaded. Local receipt could not be saved. Do not retry.'}; }
  return {...result,verified:true,recordPath};
}
