import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSrt } from '../scripts/makucut-srt.mjs';

function fmt(ms) {
  return new Date(ms).toISOString().slice(11, 23).replace('.', ',');
}

function toSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${fmt(c.startMs)} --> ${fmt(c.endMs)}\n${c.text}\n`).join('\n');
}

function build33LineSample(overrides = {}) {
  // 6 sections, 33 lines total; sections 3 and 5 repeat the same 6-line chorus.
  const sections = [
    Array.from({ length: 6 }, (_, i) => `主歌一第${i + 1}句`),
    Array.from({ length: 5 }, (_, i) => `预副歌一第${i + 1}句`),
    Array.from({ length: 6 }, (_, i) => `副歌重复第${i + 1}句`),
    Array.from({ length: 5 }, (_, i) => `主歌二第${i + 1}句`),
    Array.from({ length: 6 }, (_, i) => `副歌重复第${i + 1}句`),
    Array.from({ length: 5 }, (_, i) => `尾声第${i + 1}句`),
  ];
  const scriptText = sections.map(s => s.join('\n')).join('\n\n');
  const flat = sections.flat();
  assert.equal(flat.length, 33);
  const cues = flat.map((text, i) => {
    const startMs = i === 0 ? 14250 : i === 7 ? 48500 : i === 32 ? 198000 : 14250 + i * 5000 + (i >= 16 ? 12000 : 0);
    const endMs = i === 7 ? 51000 : i === 32 ? 201400 : startMs + 3000;
    return { id: `cue_${String(i + 1).padStart(2, '0')}`, text, startMs, endMs };
  });
  const master = { type: 'song', fileId: 'med_b05_song', durationMs: 216021, trackVersion: 1, ...overrides.master };
  const voice = { file: { fileId: master.fileId, sha256: 'sha_b05_song' }, durationMs: master.durationMs, ...overrides.voice };
  return {
    work: {
      id: 'wrk_b05_sample',
      subType: 'mv',
      revision: 12,
      pipelineBinding: { pipelineId: 'mv_song_v1' },
      mv: { version: 'mv-v5.1', master },
      timingStatus: 'confirmed',
      confirmedTimingHash: 'sha256:confirmed_b05',
      audioMaster: { voice, subtitles: { scriptText, cues } },
      ...overrides.work,
    },
    cues,
  };
}

test('SRT validation rejects ambiguity and stale bindings before any PATCH', async t=>{
  const dir = await mkdtemp(join(tmpdir(),'srt-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file = join(dir,'lyrics.srt');
  const master = {type:'song',fileId:'med_synthetic',durationMs:10000,trackVersion:1};
  const work = {id:'wrk_synthetic',subType:'mv',revision:7,pipelineBinding:{pipelineId:'mv_song_v1'},
    mv:{version:'mv-v5.1',master},timingStatus:'empty',confirmedTimingHash:null,
    audioMaster:{voice:{file:{fileId:master.fileId,sha256:'synthetic'},durationMs:10000},
      subtitles:{scriptText:'窗。\n\n---\n雨！',cues:[]}}};
  let patches=0;
  const client = {getWork:async()=>({work}),patchWork:async()=>{patches++;}};
  const preview = ()=>runSrt(client,'preflight-srt',work.id,{file});
  const first = '1\n00:00:01,001 --> 00:00:02,120\n窗。';
  const second = '2\n00:00:04,500 --> 00:00:10,000\n雨！';
  const valid = first+'\n\n'+second;
  await writeFile(file,valid);
  const {digest,revision} = await preview();
  const save = ()=>runSrt(client,'save-srt',work.id,{file,digest,revision,saveDraft:true});
  for (const bad of [first,valid+'\n\n'+second.replace(/^2/,'3'),valid.replace('。','!'),
    valid.replace('雨！','窗。'),valid.replace('04,500','02,119'),valid.replace('10,000','10,001'),
    valid.replace('10,000','04,500'),valid.replace('01,001','60,001'),valid.replace('2\n','3\n'),
    valid.replace('窗。','窗。\n雨！'),Buffer.of(255)]) {
    await writeFile(file,bad);
    await assert.rejects(preview());
  }
  await writeFile(file,valid.replace('04,500','04,501'));
  await assert.rejects(save(),/重新预检/);
  await writeFile(file,valid);
  master.trackVersion++;
  await assert.rejects(save(),/重新预检/);
  master.trackVersion--;
  work.audioMaster.voice.file.sha256='another';
  await assert.rejects(save(),/重新预检/);
  work.audioMaster.voice.file.sha256='synthetic';
  work.revision++;
  await assert.rejects(save(),/重新预检/);
  work.revision--;
  delete work.confirmedTimingHash;
  await assert.rejects(preview(),/旧版/);
  work.confirmedTimingHash='confirmed';
  work.timingStatus='needs_review';
  await assert.rejects(save(),/待复核/);
  assert.equal(patches,0);
});

test('compare-srt reads confirmed 33-line MV, reports deltas and repeated chorus order with zero writes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'srt-cmp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { work, cues } = build33LineSample();
  const nextCues = cues.map(c => ({ ...c }));
  // Line 8: 48500 -> 48700 (+200 ms), Line 33: end 201400 -> 201600 (+200 ms)
  nextCues[7].startMs = 48700;
  nextCues[32].endMs = 201600;
  // Modify only the 2nd occurrence of chorus line 1 (section 5, index 22), leaving 1st (section 3, index 11) unchanged.
  nextCues[22].startMs += 150;
  nextCues[22].endMs += 150;

  const file = join(dir, 'reimport.srt');
  await writeFile(file, toSrt(nextCues));
  let patches = 0;
  let gets = 0;
  const client = {
    getWork: async () => { gets += 1; return { work }; },
    patchWork: async () => { patches += 1; },
  };

  const report = await runSrt(client, 'compare-srt', work.id, { file });
  assert.equal(gets, 1);
  assert.equal(patches, 0);
  assert.equal(report.readOnly, true);
  assert.equal(report.writeCount, 0);
  assert.equal(report.directOverwriteAllowed, false);
  assert.equal(report.canSaveDraft, false);
  assert.equal(report.summary.scriptLines, 33);
  assert.equal(report.summary.importedCues, 33);
  assert.equal(report.summary.changedCount, 3);
  assert.equal(report.summary.timingChangedCount, 3);
  assert.equal(report.summary.unchangedCount, 30);
  assert.equal(report.summary.issueCount, 0);
  assert.ok(report.risks.some(r => r.code === 'timing_confirmed' && r.severity === 'blocking'));

  const line8 = report.items[7];
  assert.equal(line8.line, 8);
  assert.equal(line8.old.startMs, 48500);
  assert.equal(line8.next.startMs, 48700);
  assert.equal(line8.startDeltaMs, 200);
  assert.equal(line8.endDeltaMs, 0);
  assert.equal(line8.status, 'changed');

  const line33 = report.items[32];
  assert.equal(line33.line, 33);
  assert.equal(line33.old.endMs, 201400);
  assert.equal(line33.next.endMs, 201600);
  assert.equal(line33.endDeltaMs, 200);
  assert.equal(line33.status, 'changed');

  const chorus1 = report.items[11];
  const chorus2 = report.items[22];
  assert.equal(chorus1.text, chorus2.text);
  assert.equal(chorus1.section, 3);
  assert.equal(chorus1.occurrence, 1);
  assert.equal(chorus1.occurrenceTotal, 2);
  assert.equal(chorus1.status, 'unchanged');
  assert.equal(chorus2.section, 5);
  assert.equal(chorus2.occurrence, 2);
  assert.equal(chorus2.occurrenceTotal, 2);
  assert.equal(chorus2.status, 'changed');
  assert.equal(chorus2.startDeltaMs, 150);

  // Confirmed work remains blocked on preflight-srt (pointing to compare-srt) and save-srt.
  await assert.rejects(runSrt(client, 'preflight-srt', work.id, { file }), /compare-srt/);
  await assert.rejects(runSrt(client, 'save-srt', work.id, { file, revision: 12, digest: 'x', saveDraft: true }), /compare-srt/);
  assert.equal(patches, 0);
});

test('compare-srt surfaces typos, timing conflicts, line count mismatch, and track-change risks', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'srt-risks-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { work, cues } = build33LineSample({
    master: { trackVersion: 2 },
    work: { timingStatus: 'needs_review', confirmedTimingHash: 'sha256:old_track' },
  });
  const badCues = cues.map(c => ({ ...c }));
  badCues[0].text = '错字主歌一第1句';
  badCues[2].startMs = badCues[1].endMs - 10; // overlap
  badCues[3].endMs = badCues[3].startMs; // invalid zero-length
  badCues[32].endMs = 216022; // out of bounds
  badCues.push({ id: 'extra', text: '多余尾句', startMs: 217000, endMs: 218000 });

  const file = join(dir, 'bad.srt');
  await writeFile(file, toSrt(badCues));
  let patches = 0;
  const client = {
    getWork: async () => ({ work }),
    patchWork: async () => { patches += 1; },
  };

  const report = await runSrt(client, 'compare-srt', work.id, { file });
  assert.equal(patches, 0);
  assert.equal(report.canSaveDraft, false);
  const riskCodes = new Set(report.risks.map(r => r.code));
  assert.ok(riskCodes.has('timing_needs_review'));
  assert.ok(riskCodes.has('track_version_changed'));
  assert.ok(riskCodes.has('line_count_mismatch'));
  assert.ok(riskCodes.has('text_mismatch'));
  assert.ok(riskCodes.has('timing_conflict'));
  assert.ok(report.items[0].issues.some(i => i.code === 'text_mismatch'));
  assert.ok(report.items[2].issues.some(i => i.code === 'timing_overlap'));
  assert.ok(report.items[3].issues.some(i => i.code === 'timing_invalid'));
  assert.ok(report.items[32].issues.some(i => i.code === 'timing_out_of_bounds'));
  assert.ok(report.items[33].issues.some(i => i.code === 'extra_cue'));

  // Master/voice fileId mismatch is still readable via compare-srt with blocking track_mismatch.
  work.audioMaster.voice.file.fileId = 'med_other_track';
  work.timingStatus = 'unverified';
  work.confirmedTimingHash = null;
  const mismatch = await runSrt(client, 'compare-srt', work.id, { file });
  assert.equal(mismatch.canSaveDraft, false);
  assert.ok(mismatch.risks.some(r => r.code === 'track_mismatch' && r.severity === 'blocking'));

  // Legacy work without confirmedTimingHash is readable via compare-srt with timing_status_unknown.
  work.audioMaster.voice.file.fileId = work.mv.master.fileId;
  delete work.confirmedTimingHash;
  const legacy = await runSrt(client, 'compare-srt', work.id, { file });
  assert.equal(legacy.canSaveDraft, false);
  assert.ok(legacy.risks.some(r => r.code === 'timing_status_unknown' && r.severity === 'blocking'));
  assert.equal(patches, 0);
});

test('unverified preflight-srt includes additive diff summary and CLI compare-srt issues only GET', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'srt-http-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { work, cues } = build33LineSample({
    work: { timingStatus: 'unverified', confirmedTimingHash: null },
  });
  const nextCues = cues.map(c => ({ ...c }));
  nextCues[7].startMs = 48700;
  const file = join(dir, 'draft.srt');
  await writeFile(file, toSrt(nextCues));

  const client = {
    getWork: async () => ({ work }),
    patchWork: async () => { throw new Error('unexpected write'); },
  };
  const preflight = await runSrt(client, 'preflight-srt', work.id, { file });
  assert.equal(preflight.canSaveDraft, true);
  assert.equal(preflight.summary.changedCount, 1);
  assert.equal(preflight.items[7].startDeltaMs, 200);
  assert.ok(preflight.risks.some(r => r.code === 'overwrites_existing_timing' && r.severity === 'warning'));
  assert.match(preflight.digest, /^[0-9a-f]{64}$/);

  const methods = [];
  const server = createServer((req, res) => {
    methods.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ work }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const cli = fileURLToPath(new URL('../scripts/makucut.mjs', import.meta.url));
  const execFileAsync = promisify(execFile);
  const { stdout } = await execFileAsync(process.execPath, [
    cli, 'compare-srt', '--work-id', work.id, '--file', file,
    '--base-url', `http://127.0.0.1:${port}`, '--output', 'json',
  ], { env: { HOME: dir, MAKUCUT_TOKEN: 'mc_dlg_test_token_1234567890', MAKUCUT_LIVE_TESTS: '0' }, encoding: 'utf8', timeout: 5000 });
  const envelope = JSON.parse(stdout);
  assert.equal(envelope.ok, true);
  assert.equal(envelope.data.readOnly, true);
  assert.equal(envelope.data.summary.changedCount, 1);
  assert.deepEqual(methods, [`GET /api/v1/works/${work.id}`]);
});

test('SRT commands accept upload-audio --kind voice (mv.master=null) while preserving confirmed timing protection', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'srt-voice-upload-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { work, cues } = build33LineSample({
    work: { timingStatus: 'unverified', confirmedTimingHash: null },
  });
  // Simulate upload-audio --kind voice where mv.master is null and voice.file is present
  work.mv.master = null;
  const file = join(dir, 'draft.srt');
  const nextCues = cues.map((c, i) => (i === 0 ? { ...c, endMs: c.endMs - 100 } : { ...c }));
  await writeFile(file, toSrt(nextCues));

  let current = structuredClone(work);
  const client = {
    getWork: async () => ({ work: current }),
    patchWork: async (_id, _rev, patch) => {
      current = {
        ...current,
        revision: current.revision + 1,
        audioMaster: {
          ...current.audioMaster,
          subtitles: { ...current.audioMaster.subtitles, cues: patch.audioMaster.subtitles.cues },
        },
      };
      return { revision: current.revision };
    },
  };

  const preflight = await runSrt(client, 'preflight-srt', work.id, { file });
  assert.equal(preflight.master, null);
  assert.equal(preflight.count, 33);

  const saved = await runSrt(client, 'save-srt', work.id, {
    file, saveDraft: true, revision: work.revision, digest: preflight.digest,
  });
  assert.equal(saved.revision, work.revision + 1);

  const exportedOut = join(dir, 'exported.srt');
  const exported = await runSrt(client, 'export-srt', work.id, { out: exportedOut });
  assert.equal(exported.count, 33);

  // Confirmed timing protection remains enforced even when mv.master is null
  current.timingStatus = 'confirmed';
  current.confirmedTimingHash = 'hash_confirmed_123';
  await assert.rejects(runSrt(client, 'preflight-srt', work.id, { file }), /compare-srt/);

  // Instrumental mv.master remains rejected
  current.timingStatus = 'unverified';
  current.confirmedTimingHash = null;
  current.mv.master = { fileId: current.audioMaster.voice.file.fileId, durationMs: current.audioMaster.voice.durationMs, type: 'instrumental', trackVersion: 1 };
  await assert.rejects(runSrt(client, 'preflight-srt', work.id, { file }), /upload-audio --kind voice/);
});
