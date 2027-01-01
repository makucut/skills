import test from 'node:test';
import assert from 'node:assert/strict';
import { createMakucutClient } from '../scripts/makucut-client.mjs';
import { applyPreset, checkPreset } from '../scripts/makucut-presets.mjs';

const custom = text => ({ mode: 'custom', text });
const opts = { library: 'personal', id: 'p', version: 2, workId: 'w', revision: 7 };
const values = { look: custom('old'), color: custom('gold'), lighting: { mode: 'off' }, composition: custom('wide') };
const direction = { values, manual: ['color'], source: null };
const config = { kind: 'director', values: { ...values, color: custom('blue'), look: custom('new') } };
function fixture(card = config) {
  const writes = [];
  return {
    writes,
    listPresets: async () => ({items:[{id:'p',revision:5,effectVersion:2,config:card}]}),
    getWork: async () => ({work:{id:'w',revision:7,mv:{direction}}}),
    patchWork: async (...args) => writes.push(args),
  };
}

test('only MV patch adds an automatic key, personal preset updates pin the card revision', async () => {
  const requests = [];
  const client = createMakucutClient({baseUrl:'https://example.invalid', fetchImpl: async (url, req) => {
    requests.push({path:new URL(url).pathname, headers:new Headers(req.headers), body:JSON.parse(req.body)});
    return Response.json({});
  }});
  const preset = {name:'One',description:'Exact wording',cover:null,config};
  await client.createPreset(preset, 'create-001');
  await client.updatePreset('p', 5, preset, 'update-001');
  await client.patchWork('w', 7, {title:'New'});
  await client.patchWork('w', 7, {mvChange:{op:'direction',direction}});
  await client.patchWork('w', 7, {mvChange:{op:'music',music:null}}, 'change-001');
  assert.equal(requests[0].path,'/api/v1/me/presets');
  assert.equal(requests[1].path,'/api/v1/me/presets/p');
  assert.deepEqual(requests[1].body,{revision:5,preset});
  assert.equal(requests[1].headers.get('If-Match'),'"5"');
  const keys=requests.map(r=>r.headers.get('Idempotency-Key'));
  assert.deepEqual(keys.slice(0,3),['create-001','update-001',null]);
  assert.match(keys[3],/^mc_/);
  assert.equal(keys[4],'change-001');
});

test('combination keeps manual edits, selective borrow touches only color, review is read only', async () => {
  const c=fixture();
  const preview=await applyPreset(c,opts);
  assert.deepEqual(preview.mvChange.direction.values,{...values,look:custom('new')});
  assert.equal(preview.mvChange.direction.source.version,2);
  const one=await applyPreset(c,{...opts,field:'color'});
  assert.deepEqual(one.mvChange.direction,{...direction,values:{...values,color:custom('blue')}});
  assert.deepEqual(c.writes,[]);
  await applyPreset(c,{...opts,replace:true,confirm:true,key:'apply-001'});
  assert.deepEqual(c.writes[0][2].mvChange.direction.values,config.values);
  assert.equal(c.writes[0][3],'apply-001');
});

test('reject stale versions, bad dimensions and invalid camera text', async () => {
  const c=fixture();
  for (const changes of [{version:5},{revision:8},{field:'wrong'},{shotId:'s'},{replace:true,field:'color'}])
    await assert.rejects(applyPreset(c,{...opts,confirm:true,...changes}));
  assert.equal(c.writes.length,0);
  assert.throws(()=>checkPreset({name:'x',cover:null,description:'',config:{kind:'camera',value:custom('pan_rigth')}}),/Invalid camera motion/);
});

test('camera requires matching digest, edits one shot and preserves assets and text', async () => {
  const c=fixture({kind:'camera',value:custom('pan_left')});
  const shots=['a','b'].map(id=>({id,assetIds:['existing'],params:{},framePrompts:{startFrame:id}}));
  c.exportTable=async()=>({document:{workId:'w',expectedRevision:7,data:{shots:structuredClone(shots),deleteIds:[]}}});
  c.preflightTable=async()=>({canApply:true,issues:[],diff:[{}],changeDigest:'a'.repeat(64)});
  c.applyTable=async(_,body)=>c.writes.push(body);
  const input={...opts,shotId:'b',confirm:true,key:'camera-001'};
  await assert.rejects(applyPreset(c,input),/change-digest/);
  assert.equal(c.writes.length,0);
  await applyPreset(c,{...input,digest:'a'.repeat(64)});
  assert.deepEqual(c.writes[0].document.data.shots,[shots[0],{...shots[1],params:{camera:custom('pan_left')}}]);
});

test('commercial work without mv supports color-only and 4-dimension visual direction presets without faking mv', async () => {
  const writes = [];
  const client = {
    listPresets: async () => ({ items: [{ id: 'p', effectVersion: 2, config }] }),
    getWork: async () => ({
      work: { id: 'w', subType: 'commercial', revision: 7 },
      commercialDirection: null,
    }),
    patchWork: async (...args) => writes.push(args),
  };
  const colorPreview = await applyPreset(client, { ...opts, field: 'color' });
  assert.equal(colorPreview.preview, true);
  assert.deepEqual(colorPreview.mvChange.direction.values, {
    look: { mode: 'off' },
    color: custom('blue'),
    lighting: { mode: 'off' },
    composition: { mode: 'off' },
  });
  assert.deepEqual(colorPreview.mvChange.direction.manual, ['color']);
  assert.equal(writes.length, 0);

  await applyPreset(client, { ...opts, confirm: true, key: 'comm-dir-001' });
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][2].mvChange.direction.values, config.values);
  assert.equal(writes[0][3], 'comm-dir-001');

  const musicClient = {
    ...client,
    listPresets: async () => ({ items: [{ id: 'p', effectVersion: 2, config: { kind: 'song', values: { title: 'x' } } }] }),
  };
  await assert.rejects(applyPreset(musicClient, { ...opts }), /Commercial works support director and visual field presets/);
});

test('commercial color-only preview respects existing settings and detects an older site', async () => {
  const work = { id: 'w', revision: 7, subType: 'commercial' };
  const saved = { values, source: null, manual: ['look'] };
  const client = {
    listPresets: async () => ({ items: [{ id: 'p', effectVersion: 2, config }] }),
    getWork: async () => ({ work, commercialDirection: saved }),
  };
  const preview = await applyPreset(client, { ...opts, field: 'color' });
  assert.deepEqual(preview.before, saved);
  assert.deepEqual(preview.mvChange.direction.values, { ...values, color: custom('blue') });
  assert.deepEqual(preview.mvChange.direction.manual, ['look', 'color']);
  await assert.rejects(applyPreset({ ...client, getWork: async () => ({ work }) },
    { ...opts, field: 'color', confirm: true, key: 'legacy' }), /did not return commercialDirection/);
});

for (const commercial of [true, false]) {
  test('official combination and single visual card, commercial=' + commercial, async () => {
    const client = fixture();
    if (commercial) client.getWork = async () => ({
      work: {id: 'w', revision: 7, subType: 'commercial'}, commercialDirection: direction,
    });
    client.getMvPresets = async (_, pipeline) => {
      assert.equal(pipeline, commercial ? 'visual_led_v1' : 'mv_song_v1');
      return {
        systemPresets: [{id:'p', version:2, config}],
        cards: [{id:'c', version:1, field:'color', levels:['work']},
          {id:'move', version:1, field:'camera', levels:['shot']}],
      };
    };
    const base = {...opts, library:'system'};
    const preview = await applyPreset(client, {...base, field:'color'});
    assert.deepEqual(preview.mvChange.direction.values, {...values, color:custom('blue')});
    const single = {...base, id:'c', version:1};
    const one = await applyPreset(client, single);
    assert.deepEqual(one.mvChange.direction.values, {...values, color:{mode:'card',id:'c',version:1}});
    await assert.rejects(applyPreset(client, {...single,version:2}), /unavailable/);
    await assert.rejects(applyPreset(client, {...single,id:'move'}), /unavailable/);
    assert.equal(client.writes.length, 0);
    await applyPreset(client, {...single, confirm:true, key:'approved'});
    assert.deepEqual(client.writes, [['w',7,{mvChange:one.mvChange},'approved']]);
  });
}

test('commercial camera preview and confirmation only patch the named shot on a capable site', async () => {
  const camera = {mode:'card',id:'camera.pan',version:1};
  const client = fixture({kind:'camera',value:camera});
  const shot = {id:'b',params:{camera:'static'}};
  client.getWork = async () => ({work:{subType:'commercial',id:'w',revision:7,units:[{id:'u',shots:[shot]}]}});
  const catalog = {cards:[{...camera,field:'camera',levels:['shot']}],
    modeCards:{camera:{supported:true},supportedVisualOps:['shotParams']}};
  client.getMvPresets = async (_,pipeline) => {assert.equal(pipeline,'visual_led_v1'); return catalog;};
  client.patchShot = async (...args) => client.writes.push(args);
  const input = {...opts,shotId:'b',key:'test-camera'};
  for (const arg of [input,{...input,library:'system',id:camera.id,version:1}]) {
    const {review} = await applyPreset(client,arg);
    await assert.rejects(applyPreset(client,{...arg,confirm:true,digest:'x'}),/digest/);
    assert.equal(client.writes.length,0);
    await applyPreset(client,{...arg,confirm:true,digest:review.changeDigest});
    assert.deepEqual(client.writes.pop(),['w','u','b',7,{mvParams:{camera}},input.key]);
  }
  shot.productionMode = 'still';
  await assert.rejects(applyPreset(client,input),/video shot/);
  catalog.modeCards.camera.supported = false;
  await assert.rejects(applyPreset(client,input),/site/);
  assert.equal(client.writes.length,0);
});
