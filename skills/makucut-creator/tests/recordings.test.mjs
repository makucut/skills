import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMakucutClient } from '../scripts/makucut-client.mjs';

test('V5 recordings: isolated CLI and client, explicit adoption only', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'creator-recordings-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const id = 'wrk_record001', path = '/api/v1/works/'+id;
  const sections = [6,5,5,6,5,6].map((n,i) => Array.from({length:n},(_,j) => (i===4?2:i)+' lyric '+j).join('\n'));
  const lyrics = sections.join('\n\n');
  assert.equal(lyrics.split('\n').filter(Boolean).length,33);
  assert.equal(sections[2],sections[4]);
  const master = {fileId:'med_original1',type:'song',trackVersion:4,durationMs:1000};
  const work = {id,revision:7,aspectRatio:'9:16',subType:'mv',pipelineBinding:{pipelineId:'mv_song_v1'},
    audioMaster:{voice:{file:{fileId:master.fileId}},subtitles:{scriptText:lyrics,cues:[{startMs:0,endMs:500}]}},
    confirmedTimingHash:'old',mv:{version:'mv-v5.1',master,recordings:[]},mvMedia:[]};
  const before = structuredClone(work.audioMaster);
  const bytes = Buffer.alloc(16044);
  bytes.write('RIFF'); bytes.writeUInt32LE(16036,4); bytes.write('WAVEfmt ',8);
  [16,8000,16000,16000].forEach((n,i)=>bytes.writeUInt32LE(n,[16,24,28,40][i]));
  [1,1,2,16].forEach((n,i)=>bytes.writeUInt16LE(n,[20,22,32,34][i]));
  bytes.write('data',36);
  const file = join(dir,'take.wav'), out = join(dir,'listen.wav');
  await writeFile(file,bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const receipts = new Map();
  let supported = false, writes = 0, corrupt = false;
  const server = createServer(async (req,res) => {
    const send = data => res.end(JSON.stringify(data));
    if (req.url === '/api/v1/agent/manifest') return send({limits:{audioMaxBytes:20971520,audioMimeTypes:['audio/wav']}});
    if (req.url.startsWith('/api/v1/presets?')) return send({mvV5:{version:'mv-v5.1',features:supported?['recordings']:[]}});
    if (req.method==='GET' && req.url===path) return send({work});
    if (req.method==='GET' && req.url===path+'/media/med_record001') return res.end(corrupt?Buffer.alloc(bytes.length):bytes);
    writes++;
    const key = req.headers['idempotency-key'];
    assert.match(key,/^[a-z0-9-]{8,}$/);
    const request = new Request('http://localhost'+req.url,{method:req.method,body:req,headers:req.headers,duplex:'half'});
    if (req.url===path+'/audio/upload') {
      const data = await request.formData();
      assert.deepEqual([...data.keys()].sort(),['disposition','file','kind','revision','type']);
      assert.equal(data.get('disposition'),'candidate');
      assert.equal(data.get('kind'),'voice');
      assert.deepEqual(Buffer.from(await data.get('file').arrayBuffer()),bytes);
      if (receipts.has(key)) {
        if (receipts.get(key).recording.type === data.get('type')) return send(receipts.get(key));
        res.statusCode=409;
        return send({error:{code:'IDEMPOTENCY_CONFLICT',message:'changed type'}});
      }
      if (Number(data.get('revision')) !== work.revision) {
        res.statusCode=409;
        return send({error:{code:'REVISION_CONFLICT',message:'stale'}});
      }
      assert.equal(data.get('revision'),String(work.revision));
      const index = ++work.revision-7;
      const recording = {candidateId:'take'+index,fileId:'med_record00'+index,type:data.get('type'),durationMs:1000};
      work.mv.recordings.push(recording);
      work.mvMedia.push({origin:'uploaded',file:{fileId:recording.fileId,role:'audio',mimeType:'audio/wav',durationMs:1000,byteSize:bytes.length,sha256}});
      receipts.set(key,{revision:work.revision,recording,trackVersion:4});
      return send(receipts.get(key));
    }
    assert.equal(req.method,'PATCH');
    assert.equal(req.url,path);
    const {candidateId,fileId,type,durationMs} = work.mv.recordings[0];
    assert.deepEqual(await request.json(),{revision:9,mvChange:{op:'adopt',candidateId,fileId}});
    work.mv.master={fileId,type,durationMs,trackVersion:5};
    work.audioMaster.voice.file={fileId};
    work.confirmedTimingHash=null;
    work.revision++;
    return send({work});
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const baseUrl='http://127.0.0.1:'+server.address().port, token='mc_dlg_synthetic_recordings';
  const client=createMakucutClient({baseUrl,token});
  const cli=async (command,...args)=>JSON.parse((await promisify(execFile)(process.execPath,
    [fileURLToPath(new URL('../scripts/makucut.mjs',import.meta.url)),command,'--work-id',id,...args],
    {env:{HOME:dir,MAKUCUT_TOKEN:token,MAKUCUT_BASE_URL:baseUrl}})).stdout);
  const upload=()=>cli('upload-recording','--file',file,'--type','song','--revision','7','--idempotency-key','upload-song');
  await assert.rejects(upload,/mv-v5.1/);
  supported=true;
  await assert.rejects(client.uploadRecording(id,file,{type:'bgm',revision:7,idempotencyKey:'upload-bgm'}));
  assert.equal(writes,0);
  const first=await upload();
  assert.equal(first.recording.type,'song');
  assert.deepEqual(await upload(),first);
  await client.uploadRecording(id,file,{type:'instrumental',revision:8,idempotencyKey:'upload-inst'});
  await assert.rejects(client.uploadRecording(id,file,{type:'instrumental',revision:7,idempotencyKey:'upload-song'}),{status:409});
  await assert.rejects(client.uploadRecording(id,file,{type:'song',revision:7,idempotencyKey:'stale-song'}),{status:409});
  const list=await cli('list-recordings');
  assert.deepEqual(list.recordings.map(r=>[r.type,r.origin]),[['song','uploaded'],['instrumental','uploaded']]);
  const target=['--candidate-id','take1','--file-id','med_record001'];
  corrupt=true;
  await assert.rejects(cli('preview-recording',...target,'--out',out),/digest/);
  corrupt=false;
  await cli('preview-recording',...target,'--out',out);
  assert.deepEqual(await readFile(out),bytes);
  assert.deepEqual(work.audioMaster,before);
  assert.equal(work.confirmedTimingHash,'old');
  assert.equal(work.mv.master.trackVersion,4);
  const opts={revision:9,candidateId:'take1',fileId:'med_record001',idempotencyKey:'adopt-song',confirm:true};
  await assert.rejects(client.adoptRecording(id,{...opts,revision:8}),/REVISION_CONFLICT/);
  await assert.rejects(client.adoptRecording(id,{...opts,fileId:'med_record002'}));
  await assert.rejects(client.adoptRecording(id,{...opts,confirm:false}));
  work.id='wrk_unrelated';
  await assert.rejects(client.adoptRecording(id,opts));
  work.id=id;
  assert.equal(writes,5);
  const adopted=await cli('adopt-recording',...target,'--revision','9','--idempotency-key','adopt-song','--confirm');
  assert.equal(adopted.master.trackVersion,5);
  assert.equal(adopted.requiresTimingReview,true);
  assert.equal(work.audioMaster.subtitles.scriptText,lyrics);
  assert.equal(writes,6);
});

test('recording limits and safe 413 feedback', async t => {
  const { failureOutput } = await import('../scripts/makucut-output.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'limits-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const id = 'wrk_record001', version = 'mv-v5.1';
  const limits = {audioMaxBytes:20971520,audioMimeTypes:['audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/webm']};
  let posts = 0, mime;
  const client = createMakucutClient({token:'mc_dlg_fake',fetchImpl:async (url,init)=>{
    if (url.endsWith('/manifest')) return Response.json({limits});
    if (url.includes('/presets')) return Response.json({mvV5:{version,features:['recordings']}});
    if (url.endsWith('/'+id)) return Response.json({work:{id,subType:'mv',pipelineBinding:{pipelineId:'mv_song_v1'},mv:{version,recordings:[]}}});
    assert.ok(url.endsWith('/audio/upload'));
    mime = init.body.get('file').type;
    return ++posts === 1
      ? new Response('<html>private signature=bad</html>', {status:413,headers:{'x-request-id':'req-12345678'}})
      : Response.json({error:{code:'PRIVATE',message:'private',signature:'bad',traceId:'trace-87654321'}},
        {status:413,headers:{'x-request-id':'mc_dlg_fake'}});
  }});
  async function send(bytes, ext='mp3') {
    const file = join(dir,'test.'+ext);
    await writeFile(file,bytes);
    const e = await client.uploadRecording(id,file,{type:'song',revision:7,idempotencyKey:'test-only'}).catch(e=>e);
    assert.doesNotMatch(e.message+JSON.stringify(e),/private|signature|mc_dlg|PRIVATE/);
    return failureOutput('upload-recording',e).error;
  }
  for (const size of [8643440,20971520]) {
    const bytes = Buffer.alloc(size);
    bytes.write('ID3');
    const error = await send(bytes);
    assert.equal(error.httpStatus,413);
    assert.equal(error.retryPolicy,'none');
    assert.match(error.message,/先.*list-recordings/);
    assert.equal(error.context.traceId,posts===1?'req-12345678':'trace-87654321');
  }
  assert.equal(posts,2);
  assert.match((await send(Buffer.alloc(20971521))).message,/20971521.*20971520/);
  assert.match((await send(Buffer.from('fLaC fake'),'flac')).message,/FLAC.*MP3/);
  limits.audioMaxBytes = 12;
  assert.match((await send(Buffer.alloc(13))).message,/13.*12/);
  limits.audioMaxBytes = 20971520;
  assert.equal(posts,2);
  const wav = Buffer.alloc(44+601*16000);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8);
  [16,8000,16000,wav.length-44].forEach((n,i)=>wav.writeUInt32LE(n,[16,24,28,40][i]));
  [1,1,2,16].forEach((n,i)=>wav.writeUInt16LE(n,[20,22,32,34][i]));
  wav.write('data',36);
  assert.match((await send(wav,'wav')).message,/601.*600/);
  limits.audioMimeTypes = ['audio/mpeg'];
  assert.match((await send(Buffer.from('OggS'))).message,/audio\/ogg.*MP3/);
  assert.equal(posts,2);
  limits.audioMimeTypes.push('audio/ogg','audio/mp4','audio/webm');
  for (const [header,type] of [['0000ftypM4A ','audio/mp4'],['OggS','audio/ogg'],['1a45dfa3','audio/webm']]) {
    assert.equal((await send(Buffer.from(header,type==='audio/webm'?'hex':'utf8'))).httpStatus,413);
    assert.equal(mime,type);
  }
});
