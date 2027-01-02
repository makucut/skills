import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const required = {
  creator: ['get-work', 'commercialDirection', '--field color', '三视图', 'prepare-frames', 'check-frames', 'upload-shot', 'params.framing', 'compositionSketches', 'videoClip', 'frame_start', '回读', '盲评'],
  director: ['东方墨韵','都市霓虹','落日手绘','冷光动画','西窗烛影','生活纪实','产品展示','配器','编曲','水平摇摄','单镜例外'],
  'local-worker': ['resume-result','--asset-id','shot_first_frame','doctor','inventory','local-models','run --once --work-id wrk_example0001 --job-id wjb_example0001','status','结果未知不重发']
};
for (const [name, terms] of Object.entries(required)) {
  const url = new URL('../skills/makucut-' + name + '/SKILL.md', import.meta.url);
  const local = readFileSync(url, 'utf8');
  for (const term of terms) assert.ok(local.includes(term), name + ' missing ' + term);
  for (const [,path] of local.matchAll(/\]\((references\/[^)#]+)/g)) {
    assert.ok(readFileSync(new URL(path,url),'utf8').trim());
  }
}

const worker = readFileSync(new URL('../skills/makucut-local-worker/SKILL.md', import.meta.url), 'utf8');
for (const term of ['"provider":"command"', 'adapterId', 'adapterLabel', 'local_adapter_unavailable', 'inventory --upload', '--credentials-file', 'jobs.json', 'results.json', 'maxReferences', '自动回填']) {
  assert.ok(worker.includes(term), 'missing local handoff term ' + term);
}
const creator = readFileSync(new URL('../skills/makucut-creator/SKILL.md', import.meta.url), 'utf8');
assert.ok(!creator.includes('首帧含草图最多三图'));
assert.ok(creator.includes('按所选渠道与模型核对'));

for (const text of [creator, worker]) {
  for (const term of ['shot_last_frame', '--frame end', 'referenceFrame.endFrame']) assert.ok(text.includes(term), term);
  assert.doesNotMatch(text, /带草图尾帧暂不支持/);
}
assert.match(worker, /run --once --work-id \S+ --job-id \S+ --frame end --config/);
