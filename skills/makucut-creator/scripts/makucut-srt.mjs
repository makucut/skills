import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function time(ms) {
  return new Date(ms).toISOString().slice(11,23).replace('.',',');
}

function validate(rows, lines, duration) {
  check(rows.length && rows.length === lines.length && rows.length <= 5000,
    `字幕 ${rows.length} 条，定稿 ${lines.length} 行。请逐行核对，最多 5000 条。`);
  rows.forEach(({text,startMs,endMs},i)=>{
    check(text===lines[i] && text.length<=200, `第 ${i+1} 行与定稿不符或超过 200 字符，请核对标点及顺序。`);
    check(Number.isSafeInteger(startMs) && Number.isSafeInteger(endMs) &&
      startMs >= (rows[i-1]?.endMs ?? 0) && endMs>startMs && endMs<=duration,
      `第 ${i+1} 条时间重叠、倒序或超出主轨（${duration} ms）。`);
  });
}

function parse(text) {
  const ms = ([h,m,s,f]) => ((+h*60 + +m)*60 + +s)*1000 + +f;
  return text.replace(/\r\n?/g,'\n').replace(/^\n+|\n+$/g,'').split(/\n(?:[ \t]*\n)+/).map((block,i)=>{
    const [number,range,line,...rest] = block.split('\n');
    const match = /^(\d\d):([0-5]\d):([0-5]\d),(\d{3})[ \t]+-->[ \t]+(\d\d):([0-5]\d):([0-5]\d),(\d{3})$/.exec(range);
    check(number===String(i+1) && match && line && !rest.length, `第 ${i+1} 条需连续编号、毫秒时间及单行歌词。`);
    return {startMs:ms(match.slice(1,5)),endMs:ms(match.slice(5)),text:line};
  });
}

export async function runSrt(client,command,workId,options) {
  const save = command==='save-srt';
  if (save) check(options.saveDraft===true,'请先预检，明确保存需 --save-draft。');
  const read = async () => (await client.getWork(workId)).work;
  const work = await read();
  const master = work?.mv?.master;
  const {voice,subtitles} = work?.audioMaster ?? {};
  check(work?.id===workId && work.subType==='mv' && !work.demo?.enabled && work.mv?.version==='mv-v5.1' &&
    work.pipelineBinding?.pipelineId==='mv_song_v1' && master?.type==='song' &&
    master.fileId && voice?.file?.fileId===master.fileId && master.durationMs===voice.durationMs &&
    Number.isSafeInteger(master.durationMs) && master.durationMs>0 && master.durationMs<86400000 &&
    Number.isSafeInteger(master.trackVersion) && Number.isSafeInteger(work.revision) &&
    subtitles?.scriptText?.trim() && Array.isArray(subtitles.cues),'请核对 V5 音乐 MV、已采用的人声主轨与定稿。');
  const lines = subtitles.scriptText.split(/\r\n?|\n/).filter(line=>line.trim() && line.trim()!=='---');
  const info = {workId,revision:work.revision,master,timingStatus:work.timingStatus};
  if (command==='export-srt') {
    validate(subtitles.cues,lines,master.durationMs);
    const content = subtitles.cues.map((c,i)=>`${i+1}\n${time(c.startMs)} --> ${time(c.endMs)}\n${c.text}\n`).join('\n');
    await writeFile(options.out,content,{flag:'wx',mode:0o600});
    return {...info,count:subtitles.cues.length,out:options.out};
  }
  // Older first-manual writes can auto-confirm when the hash is absent.
  check(work.confirmedTimingHash===null && ['empty','unverified'].includes(work.timingStatus),
    '仅允许未确认草稿。已确认、待复核或旧版校时状态不明时停止。');
  const rows = parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(options.file)));
  validate(rows,lines,master.durationMs);
  if (subtitles.cues.length) validate(subtitles.cues,lines,master.durationMs);
  const digest = createHash('sha256').update(JSON.stringify([info,voice.file.sha256,subtitles,rows])).digest('hex');
  const preview = {...info,digest,count:rows.length,startMs:rows[0].startMs,endMs:rows.at(-1).endMs};
  if (!save) return {...preview,times:rows.map(({startMs,endMs},i)=>({line:i+1,startMs,endMs}))};
  check(options.revision===work.revision && options.digest===digest,'作品、主轨或字幕已变化，请重新预检。');
  const cues = rows.map(({startMs,endMs,text},i)=>({
    ...(subtitles.cues[i] ?? {id:'cue_'+randomUUID().replaceAll('-',''),text}),startMs,endMs,
  }));
  await client.patchWork(workId,work.revision,{audioMaster:{subtitles:{cues}}});
  const after = await read();
  check(after?.id===workId && after.revision===work.revision+1 && after.timingStatus==='unverified' &&
    after.confirmedTimingHash===null && isDeepStrictEqual(after.mv?.master,master) &&
    isDeepStrictEqual(after.audioMaster.voice,voice) && isDeepStrictEqual(after.audioMaster.subtitles,{...subtitles,cues}),
    '保存后回读不一致，请先用 get-work 核对，不要重复提交。');
  return {...preview,revision:after.revision,timingStatus:after.timingStatus};
}
