import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/makucut.mjs',import.meta.url));
const run = (...args) => promisify(execFile)(process.execPath,[cli,'compare-card',...args]);
const id = 'wrk_compare1', unit = 'uni_compare1', shot = 'sht_compare1';
const custom = {mode:'custom',text:'private-text'};
const cold = {mode:'card',id:'light.cold',version:1};
const card = {version:1,access:'basic',levels:['work','unit','shot'],field:'lighting',
  tasks:['firstFrame','lastFrame','textToVideo'],pipelines:['mv_song_v1'],prompt:'private-text'};
const work = {id,revision:4,subType:'mv',pipelineBinding:{pipelineId:'mv_song_v1'},
  mvVisual:{lighting:cold,color:{mode:'off'}},units:[
    {id:unit,shots:[
      {id:shot,mvParams:{},framePrompts:{motionType:'action',startFrame:'private-text'}},
      {id:'sht_compare2',mvParams:{lighting:custom},productionMode:'still'},
      {id:'sht_compare3',params:{lighting:'private-text',color:''}},
    ]},
    {id:'uni_compare2',mvVisual:{lighting:custom},shots:[{id:'sht_compare4',mvParams:{}}]},
  ]};
const catalog = {catalogVersion:'test',mvSupport:{concepts:true},mvTables:{advanced:false},
  cards:[{...card,id:cold.id,name:'冷窗光'},{...card,id:'light.candle',name:'烛光'},
    {...card,id:'color.red',field:'color',name:'朱红'},{...card,id:'light.pro',access:'advanced',name:'高级'}],
  concepts:[{library:'system',id:'concept.story',version:1,field:'concept',name:'讲故事',access:'basic',tasks:['outline']}]};

test('compare-card explains inheritance without submitting anything', async t => {
  assert.match((await run('--help')).stdout,/只读/);
  const calls = [];
  let denied = false, incomplete = false;
  const server = createServer((req,res)=>{
    calls.push([req.method,req.url]);
    if (denied) res.writeHead(403);
    res.end(JSON.stringify(denied ? {error:{message:'private-text'}} :
      req.url.startsWith('/api/v1/presets?') ? catalog : {work:incomplete ? {id} : work}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const base = ['--base-url','http://127.0.0.1:'+server.address().port,'--work-id',id,'--version','1'];
  async function compare(cardId,scope='work',...args) {
    const {stdout} = await run(...base,'--card-id',cardId,'--scope',scope,...args,'--output','json');
    assert.doesNotMatch(stdout,/private-text/);
    return JSON.parse(stdout).data;
  }
  const report = await compare('light.candle');
  assert.match(report.summary,/冷窗光.*烛光/);
  assert.deepEqual(report.shots.map(r=>r.change),['changed','kept','kept','kept']);
  assert.deepEqual(report.shots[0].possible,['firstFrame','lastFrame','textToVideo']);
  assert.ok(report.excluded.includes('imageToVideo'));
  assert.equal(report.generationCredits,null);
  assert.equal(report.execution,'unknown');
  assert.equal(report.shots[3].before.source,'unit');
  const second = await compare('light.candle','unit','--unit-id','uni_compare2');
  assert.equal(second.target.replacesCustom,true);
  assert.equal(second.shots.length,1);
  const single = await compare('light.candle','shot','--unit-id',unit,'--shot-id','sht_compare2');
  assert.equal(single.target.replacesCustom,true);
  assert.deepEqual(single.shots[0].possible,['firstFrame']);
  assert.equal((await compare(cold.id)).shots[0].change,'unchanged');
  assert.equal((await compare('color.red')).target.before.mode,'off');
  const outline = await compare('concept.story');
  assert.deepEqual(outline.possible,['outline']);
  assert.deepEqual(outline.shots,[]);
  assert.equal((await compare('light.pro')).eligibility,'blocked');
  assert.equal((await compare('missing')).eligibility,'unknown');
  await assert.rejects(compare('light.candle','shot','--unit-id','uni_compare2','--shot-id',shot));
  await assert.rejects(compare('concept.story','unit','--unit-id',unit));
  await assert.rejects(compare('light.candle','work','--shot-id',shot));
  const unitChange = await compare('light.candle','unit','--unit-id',unit);
  assert.equal(unitChange.shots[0].after.source,'unit');
  assert.equal(unitChange.shots[1].change,'kept');
  assert.match(unitChange.summary,/目录未列入.*图生视频/);
  incomplete=true;
  assert.equal((await compare('light.candle')).eligibility,'unknown');
  denied=true;
  assert.equal((await compare('light.candle')).execution,'unknown');
  assert.ok(calls.length>0);
  for (const [method,path] of calls) {
    assert.equal(method,'GET');
    assert.ok(path==='/api/v1/works/'+id || path==='/api/v1/presets?pipelineId=mv_song_v1&locale=zh-CN');
  }
});
