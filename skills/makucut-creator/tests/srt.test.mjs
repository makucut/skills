import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSrt } from '../scripts/makucut-srt.mjs';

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
