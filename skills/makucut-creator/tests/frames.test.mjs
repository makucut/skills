import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, readFile, rm, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareFrames,checkFrames,uploadFrame} from '../scripts/makucut-frames.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'frames-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const pack = join(root,'pack'), profile = join(root,'profile.json');
  const work = {id:'wrk_test',revision:1,subType:'commercial',units:[{id:'u',shots:[
    {id:'s',order:0,framePrompts:{motionType:'action',endFrame:'B'}},
    {id:'still',order:1,productionMode:'still'}]}]};
  const ids = {workId:work.id,revision:1};
  const client = {
    getWork:async()=>({work}),
    getReferencePrompts:async(_, {stage,shotId})=>({...ids,stage,supported:true,
      targets:work.units[0].shots.filter(s=>!shotId||s.id===shotId).map(s=>({
        unitId:'u',shotId:s.id,prompt:'  原文\n'+stage+'  ',references:[{fileId:'med_'+stage}]}))}),
    getFrameReferences:async(_,shotId,unitId,role)=>({...ids,unitId,shotId,invalidRefs:[],disabledReasons:[],
      references:[{fileId:'med_frame_'+role,mimeType:'image/png',purpose:'composition_sketch'}]}),
    downloadMedia:async(_,id)=>({bytes:Buffer.from(id),contentType:'image/png'})
  };
  const script = join(root,'adapter.mjs');
  await writeFile(script,`
    import {readFileSync,writeFileSync} from 'node:fs';
    const jobs=JSON.parse(readFileSync(process.argv[2]));
    if(jobs.some(j=>j.prompt !== '  原文\\n'+j.stage+'  ')) process.exit(1);
    const results=jobs.map(j=>{
      const file=j.key+'.png';
      writeFileSync(file,readFileSync(j.references[0].path));
      return {key:j.key,status:'success',file};
    });
    writeFileSync(process.argv[3],JSON.stringify(results));
  `);
  const config = {command:[process.execPath,script],maxReferences:1,frames:['startFrame','endFrame']};
  await writeFile(profile,JSON.stringify(config));
  const prepare = () => prepareFrames(client,{'work-id':work.id,out:pack});
  return {work,client,config,prepare,pack,profile,root};
}

test('preserve exact prompt, skip still tails, verify offline, run once, register locally', async t=>{
  const {client,prepare,pack,profile}=await fixture(t);
  const out=await prepare();
  assert.equal(out.count,3);
  assert.equal(out.skipped[0].shotId,'still');
  assert.equal((await checkFrames(null,{pack,profile})).verified,'offline-profile');
  assert.ok(!(await readdir(pack)).includes('started.json'));
  const result=await checkFrames(client,{pack,profile,execute:true});
  assert.equal(result.uploaded,false);
  const {outputs}=JSON.parse(await readFile(result.receipt));
  assert.equal(outputs.length,3);
  assert.equal(await readFile(outputs[1].path,'utf8'),'med_frame_end');
  await assert.rejects(checkFrames(client,{pack,profile,execute:true}),/EEXIST/);
  await assert.rejects(prepare(),/EEXIST/);
});
test('stop before invocation on overflow, stale revision and input changes',async t=>{
  const {work,client,prepare,pack,config,profile}=await fixture(t);
  await prepare();
  const run=()=>checkFrames(client,{pack,profile,execute:true});
  await writeFile(profile,JSON.stringify({...config,maxReferences:0}));
  await assert.rejects(run(),/reference count/);
  await writeFile(profile,JSON.stringify(config));
  work.revision++;
  await assert.rejects(run(),/Stale/);
  work.revision--;
  const original=client.getReferencePrompts;
  client.getReferencePrompts=async(...args)=>{
    const data=await original(...args);
    data.targets[0].prompt='changed';
    return data;
  };
  await assert.rejects(run(),/Platform inputs changed/);
  await writeFile(join(pack,'med_frame_end.png'),'bad');
  await assert.rejects(run(),/med_frame_end/);
  await writeFile(join(pack,'jobs.json'),'[]');
  await assert.rejects(run(),/jobs.json changed/);
  assert.ok(!(await readdir(pack)).includes('started.json'));
});
test('do not silently drop targets, mismatch references or retain partial exports',async t=>{
  const {client,prepare,root}=await fixture(t);
  const orig=client.getReferencePrompts;
  client.getReferencePrompts=async(...args)=>({...await orig(...args),targets:[]});
  await assert.rejects(prepare(),/missing or ambiguous/);
  client.getReferencePrompts=orig;
  const refs=client.getFrameReferences;
  client.getFrameReferences=async(...args)=>({...await refs(...args),references:[]});
  await assert.rejects(prepare(),/order differ/);
  client.getFrameReferences=refs;
  client.downloadMedia=async()=>{throw new Error('missing file')};
  await assert.rejects(prepare(),/missing file/);
  assert.ok(!(await readdir(root)).includes('pack'));
});

test('manual and adapter images use one revision-checked upload and readback', async t=>{
  const {client,work,profile,pack,prepare}=await fixture(t);
  await prepare();
  await checkFrames(client,{pack,profile,execute:true});
  const selected = work.units[0].shots[0];
  selected.referenceFrame={};
  const calls=[];
  client.uploadShotMedia=async (id,u,s,file,opts)=>{
    assert.deepEqual([id,u,s,opts.revision],[work.id,'u','s',work.revision]);
    calls.push(opts.slot);
    const frame=opts.slot==='referenceFrame'?'startFrame':'endFrame';
    const output={fileId:'med_'+frame};
    selected.referenceFrame[frame]=output;
    return {file:output,revision:++work.revision};
  };
  const manual={pack,key:'s-startFrame',file:join(pack,'med_frame_start.png')};
  await assert.rejects(uploadFrame(client,{...manual,slot:'endFrame'}),/override/);
  assert.equal((await uploadFrame(client,manual)).verified,true);
  const automatic={pack,key:'s-endFrame'};
  await assert.rejects(uploadFrame(client,automatic),/Stale/);
  const original=client.getReferencePrompts;
  client.getReferencePrompts=async (...args)=>({...await original(...args),revision:work.revision});
  const refs=client.getFrameReferences;
  client.getFrameReferences=async (...args)=>({...await refs(...args),revision:work.revision});
  assert.equal((await uploadFrame(client,{...automatic,revision:'2'})).verified,true);
  await writeFile(join(pack,'s-endFrame.png'),'replaced');
  await assert.rejects(uploadFrame(client,automatic),/Result file changed/);
  assert.deepEqual(calls,['referenceFrame','endFrame']);
});

test('native or hand-drawn image needs no profile, adapter receipt or model call',async t=>{
  const {work,client,prepare,pack,root}=await fixture(t);
  await prepare();
  const image=join(root,'chosen.png');
  await writeFile(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  const selected=work.units[0].shots[0];
  selected.referenceFrame={endFrame:{fileId:'med_previous'}};
  client.uploadShotMedia=async (id,u,s,file,opts)=>{
    assert.deepEqual([id,u,s,file,opts.slot,opts.revision],[work.id,'u','s',image,'referenceFrame',1]);
    selected.referenceFrame.startFrame={fileId:'med_chosen'};
    return {file:selected.referenceFrame.startFrame,revision:++work.revision};
  };
  const result=await uploadFrame(client,{pack,key:'s-startFrame',file:image});
  assert.equal(result.verified,true);
  assert.equal(selected.referenceFrame.endFrame.fileId,'med_previous');
  assert.equal(JSON.parse(await readFile(result.recordPath)).source,'manual');
  assert.deepEqual((await readdir(pack)).filter(f=>['started.json','results.json','receipt.json'].includes(f)),[]);
});
