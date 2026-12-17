// Project public MV settings only. Never serialize source documents or compiled prompts.
const tasks = ['outline','units','shotList','asset','firstFrame','lastFrame','textToVideo','imageToVideo','music'];
const levels = ['work','unit','shot'];
const names = {firstFrame:'首帧',lastFrame:'尾帧',textToVideo:'文生视频',imageToVideo:'图生视频',
  outline:'大纲',units:'单元',shotList:'拆镜',asset:'素材',music:'音乐'};
const labels = {work:'作品',unit:'单元',shot:'镜头'};
const costs = {previewCredits:0,generationCredits:null,execution:'unknown',mediaChanged:false};
const note = '现有媒体不变。预检 0 积分，生成资格未核实，未报价，生成费用未知。';
const unknown = () => ({...costs,eligibility:'unknown',summary:'资料或读取权限不足，影响未知。'+note});
const invalid = () => { throw new Error('请核对卡片版本、作用域及镜头所属单元。'); };
const matches = (items,id) => items.filter(x=>x.id===id);
const validId = (value,prefix) => typeof value==='string' && value.startsWith(prefix) && /^[a-z]{3}_[a-zA-Z0-9_-]{8,32}$/.test(value);

export async function compareCard(client,flags) {
  const {scope,'work-id':workId,'unit-id':unitId,'shot-id':shotId,'card-id':id,version} = flags;
  const level = levels.indexOf(scope);
  if (level<0 || !validId(workId,'wrk_') || typeof id!=='string' || !id.trim() ||
      typeof version!=='string' || !/^[1-9][0-9]*$/.test(version) || !Number.isSafeInteger(+version) ||
      (level>=1 ? !validId(unitId,'uni_') : unitId!==undefined) ||
      (level===2 ? !validId(shotId,'sht_') : shotId!==undefined)) invalid();

  let work, catalog;
  try {
    ({work} = await client.getWork(workId));
    catalog = await client.getMvPresets();
  } catch (e) {
    if ([401,403,404].includes(e.status)) return unknown();
    throw new Error('读取失败，请核对连接后重新预检。');
  }
  if (work?.id!==workId || work.subType!=='mv' || work.demo?.enabled ||
      work.pipelineBinding?.pipelineId!=='mv_song_v1' || !Number.isSafeInteger(work.revision) ||
      !Array.isArray(work.units) || !Array.isArray(catalog?.cards) ||
      (catalog.concepts!==undefined && !Array.isArray(catalog.concepts))) return unknown();
  const units = level ? matches(work.units,unitId) : work.units;
  if (level && units.length!==1) invalid();
  if (units.some(u=>!validId(u.id,'uni_') || !Array.isArray(u.shots))) return unknown();
  if (shotId && matches(units[0].shots,shotId).length!==1) invalid();
  const choices = [...catalog.cards,...(catalog.concepts??[])].filter(c=>c.id===id && c.version===+version);
  if (choices.length!==1) return unknown();
  const card = choices[0], field = card.field;
  const concept = field==='concept';
  if (typeof card.name!=='string' || !card.name || !Array.isArray(card.tasks) || !card.tasks.length || !['basic','advanced'].includes(card.access)) return unknown();
  if (concept) {
    if (level) invalid();
    if (!catalog.mvSupport?.concepts || card.library!=='system' || !card.tasks.includes('outline')) return unknown();
  } else {
    if (!Array.isArray(card.levels) || !Array.isArray(card.pipelines)) return unknown();
    if (!['lighting','color'].includes(field) || !card.levels?.includes(scope) ||
        !card.pipelines?.includes('mv_song_v1')) invalid();
  }
  const eligibility = card.access==='basic' || catalog.mvTables?.advanced===true ? 'available'
    : catalog.mvTables?.advanced===false ? 'blocked' : 'unknown';
  const declared = tasks.filter(t=>card.tasks.includes(t));
  const report = {...costs,workId,revision:work.revision,scope,unitId,shotId,field,cardId:id,version:+version,
    catalogVersion:catalog.catalogVersion,access:card.access,eligibility,declared,
    excluded:tasks.filter(t=>!declared.includes(t)),shots:[]};
  const access = eligibility==='available'?'目录可选':eligibility==='blocked'?'当前无高级资格':'卡片资格未知';
  if (concept) return {...report,possible:['outline'],
    summary:card.name+' 仅供下次生成视觉大纲，现有大纲与分镜保留。'+access+'。'+note};

  const next = {mode:'card',id,version:+version};
  function resolve(chain) {
    for (let i=chain.length-1;i>=0;i--) {
      const value = chain[i];
      if (value===undefined || value?.mode==='inherit') continue;
      const source = levels[i];
      if (value?.mode==='custom') return {source,mode:'custom',name:'手动设置'};
      if (value?.mode==='off') return {source,mode:'off',name:'已关闭'};
      if (value?.mode==='card') {
        const ref = catalog.cards.find(c=>c.field===field && c.id===value.id && c.version===value.version);
        if (ref) return {source,mode:'card',id:ref.id,version:ref.version,name:ref.name};
      }
      return {source,mode:'unknown',name:'未知'};
    }
    return {source:null,mode:'unknown',name:'未指定'};
  }
  function diff(chain) {
    const before = resolve(chain);
    const after = resolve(chain.map((v,i)=>i===level?next:v));
    const change = before.mode==='unknown' ? 'unknown' : levels.indexOf(before.source)>level ? 'kept'
      : before.id===id && before.version===+version ? 'unchanged' : 'changed';
    const manual = before.mode==='custom' || (before.source==='work' && work.mv?.direction?.manual?.includes(field)===true);
    return {before,after,change,replacesCustom:change==='changed' && before.source===scope && manual};
  }
  const parent = [work.mvVisual?.[field]];
  if (!level) report.target = diff(parent);
  for (const unit of units) {
    const chain = [...parent,unit.mvVisual?.[field]];
    if (level===1) report.target = diff(chain);
    for (const shot of unit.shots) {
      if (shotId && shot.id!==shotId) continue;
      if (!validId(shot.id,'sht_')) return unknown();
      // Legacy shots store authored text in params until the first table edit.
      const legacy = shot.params?.[field];
      const local = shot.mvParams ? shot.mvParams[field] : typeof legacy!=='string'
        ? {mode:'unknown'} : legacy.trim() ? {mode:'custom'} : undefined;
      const row = diff([...chain,local]);
      if (level===2) report.target = row;
      const possible = row.change==='changed' ? declared.filter(t=>
        t==='firstFrame' || (shot.productionMode!=='still' && (t==='textToVideo' ||
          (t==='lastFrame' && shot.framePrompts?.motionType==='action' && !shot.mvSingleFrame)))) : [];
      report.shots.push({unitId:unit.id,shotId:shot.id,...row,possible});
    }
  }
  const describe = r => r.before.name+'（'+(labels[r.before.source]??'来源未知')+'） → '+r.after.name+
    '（'+(labels[r.after.source]??'来源未知')+'）'+(r.replacesCustom?'，替换同层手改':'');
  const omitted = report.excluded.map(t=>names[t]).join('、');
  report.summary = [labels[scope]+(field==='lighting'?'光影':'色彩')+'：'+describe(report.target),
    ...report.shots.map(r=>r.shotId+' '+describe(r)+'，'+({
      kept:'保留下层设置',unchanged:'生效值不变',unknown:'影响未知',
      changed:r.possible.length?'下次可能影响'+r.possible.map(t=>names[t]).join('、'):'任务待核',
    })[r.change]),...(omitted?['目录未列入：'+omitted] : []),access+'。'+note].join('\n');
  return report;
}
