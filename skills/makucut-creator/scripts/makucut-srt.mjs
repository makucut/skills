import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function time(ms) {
  return new Date(ms).toISOString().slice(11,23).replace('.',',');
}

function validDuration(ms) {
  return Number.isSafeInteger(ms) && ms > 0 && ms < 86400000;
}

function timeOrNull(ms) {
  return Number.isSafeInteger(ms) && ms >= 0 && ms < 86400000 ? time(ms) : null;
}

function parseScriptLines(scriptText) {
  const parts = scriptText.replace(/\r\n?/g,'\n').split(/\n(?:[ \t]*\n)+|^[ \t]*---[ \t]*$/m);
  const raw = [];
  let section = 0;
  for (const part of parts) {
    const kept = part.split('\n').filter(line => line.trim() && line.trim() !== '---');
    if (!kept.length) continue;
    section += 1;
    for (const text of kept) raw.push({ section, text });
  }
  const totals = new Map();
  for (const entry of raw) totals.set(entry.text, (totals.get(entry.text) ?? 0) + 1);
  const seen = new Map();
  return raw.map((entry, i) => {
    const occurrence = (seen.get(entry.text) ?? 0) + 1;
    seen.set(entry.text, occurrence);
    return { line: i + 1, section: entry.section, text: entry.text, occurrence, occurrenceTotal: totals.get(entry.text) };
  });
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
  const trimmed = text.replace(/\r\n?/g,'\n').replace(/^\n+|\n+$/g,'');
  if (!trimmed) return [];
  const blocks = trimmed.split(/\n(?:[ \t]*\n)+/);
  check(blocks.length <= 5000, `字幕 ${blocks.length} 条，超过上限 5000 条。`);
  return blocks.map((block,i)=>{
    const [number,range,line,...rest] = block.split('\n');
    const match = /^(\d\d):([0-5]\d):([0-5]\d),(\d{3})[ \t]+-->[ \t]+(\d\d):([0-5]\d):([0-5]\d),(\d{3})$/.exec(range);
    check(number===String(i+1) && match && line && !rest.length, `第 ${i+1} 条需连续编号、毫秒时间及单行歌词。`);
    return {startMs:ms(match.slice(1,5)),endMs:ms(match.slice(5)),text:line};
  });
}

function formatCue(cue) {
  if (!cue) return null;
  return {
    startMs: cue.startMs,
    endMs: cue.endMs,
    start: timeOrNull(cue.startMs),
    end: timeOrNull(cue.endMs),
    text: cue.text,
  };
}

function validCueTiming(cue, prevEndMs, durationMs) {
  return Number.isSafeInteger(cue.startMs) && Number.isSafeInteger(cue.endMs) &&
    cue.startMs >= prevEndMs && cue.endMs > cue.startMs &&
    (durationMs <= 0 || cue.endMs <= durationMs);
}

function buildSrtDiff({ work, master, voice, masterValid, scriptLines, existingCues, rows, durationMs }) {
  const total = Math.max(scriptLines.length, existingCues.length, rows.length);
  const items = [];
  let changedCount = 0;
  let timingChangedCount = 0;
  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;
  let textMismatchCount = 0;
  let timingConflictCount = 0;
  let issueCount = 0;

  for (let i = 0; i < total; i += 1) {
    const lineObj = scriptLines[i] ?? null;
    const oldCue = existingCues[i] ?? null;
    const row = rows[i] ?? null;
    const prevRow = i > 0 ? rows[i - 1] : null;
    const prevOld = i > 0 ? existingCues[i - 1] : null;
    const issues = [];
    const loc = lineObj && lineObj.occurrenceTotal > 1
      ? `第 ${i + 1} 行（第 ${lineObj.section} 段，重复歌词第 ${lineObj.occurrence}/${lineObj.occurrenceTotal} 次）`
      : lineObj ? `第 ${i + 1} 行（第 ${lineObj.section} 段）` : `第 ${i + 1} 行`;

    if (!lineObj && row) issues.push({ code: 'extra_cue', message: `${loc} 为多余字幕，定稿无对应行。` });
    if (lineObj && !row) issues.push({ code: 'missing_cue', message: `${loc} 缺少对应字幕。` });
    if (lineObj && row) {
      if (row.text !== lineObj.text) {
        issues.push({ code: 'text_mismatch', message: `${loc} 歌词与定稿不符（错字、标点或顺序差异）。` });
      }
      if (row.text.length > 200) {
        issues.push({ code: 'text_too_long', message: `${loc} 超过 200 字符。` });
      }
    }
    if (oldCue && lineObj && oldCue.text !== lineObj.text) {
      issues.push({ code: 'old_text_mismatch', message: `${loc} 原已保存字幕与定稿不符。` });
    }
    if (row) {
      const invalid = !Number.isSafeInteger(row.startMs) || !Number.isSafeInteger(row.endMs) || row.endMs <= row.startMs;
      if (invalid) issues.push({ code: 'timing_invalid', message: `${loc} 时间无效（起止非整数或结束不晚于开始）。` });
      if (prevRow && Number.isSafeInteger(prevRow.endMs) && Number.isSafeInteger(row.startMs) && row.startMs < prevRow.endMs) {
        issues.push({ code: 'timing_overlap', message: `${loc} 与前句重叠或倒序（${row.startMs} < ${prevRow.endMs} ms）。` });
      }
      if (durationMs > 0 && Number.isSafeInteger(row.endMs) && row.endMs > durationMs) {
        issues.push({ code: 'timing_out_of_bounds', message: `${loc} 超出主轨时长（${row.endMs} > ${durationMs} ms）。` });
      }
    }
    if (oldCue && !validCueTiming(oldCue, prevOld?.endMs ?? 0, durationMs)) {
      issues.push({ code: 'old_timing_invalid', message: `${loc} 原已保存时间无效、重叠或超出主轨。` });
    }

    const startDeltaMs = oldCue && row && Number.isSafeInteger(oldCue.startMs) && Number.isSafeInteger(row.startMs)
      ? row.startMs - oldCue.startMs : null;
    const endDeltaMs = oldCue && row && Number.isSafeInteger(oldCue.endMs) && Number.isSafeInteger(row.endMs)
      ? row.endMs - oldCue.endMs : null;
    const timingChanged = Boolean(oldCue && row && (startDeltaMs !== 0 || endDeltaMs !== 0));
    let status;
    if (!oldCue && row) { status = 'added'; addedCount += 1; }
    else if (oldCue && !row) { status = 'removed'; removedCount += 1; }
    else if (oldCue && row && (timingChanged || oldCue.text !== row.text)) { status = 'changed'; changedCount += 1; }
    else if (oldCue && row) { status = 'unchanged'; unchangedCount += 1; }
    else { status = 'missing'; }

    if (timingChanged) timingChangedCount += 1;
    if (issues.some(x => x.code === 'text_mismatch' || x.code === 'old_text_mismatch' || x.code === 'text_too_long')) textMismatchCount += 1;
    if (issues.some(x => x.code === 'timing_invalid' || x.code === 'timing_overlap' || x.code === 'timing_out_of_bounds' || x.code === 'old_timing_invalid')) timingConflictCount += 1;
    issueCount += issues.length;

    items.push({
      line: i + 1,
      section: lineObj?.section ?? null,
      text: lineObj?.text ?? null,
      occurrence: lineObj?.occurrence ?? null,
      occurrenceTotal: lineObj?.occurrenceTotal ?? null,
      old: formatCue(oldCue),
      next: formatCue(row),
      startDeltaMs,
      endDeltaMs,
      status,
      issues,
    });
  }

  const risks = [];
  if (!masterValid) {
    risks.push({ code: 'track_mismatch', severity: 'blocking',
      message: '主轨与人声文件或时长不一致（或非已采用歌曲主轨），存在换轨风险，禁止直接保存。' });
  }
  if (work.timingStatus === 'confirmed') {
    risks.push({ code: 'timing_confirmed', severity: 'blocking',
      message: '当前校时已确认，仅允许只读比较；直接覆盖已禁止。' });
  } else if (work.timingStatus === 'needs_review') {
    risks.push({ code: 'timing_needs_review', severity: 'blocking',
      message: '当前校时处于待复核状态（通常为换轨或变动后），存在换轨错位风险，禁止直接保存。' });
  } else if (work.confirmedTimingHash !== null || !['empty', 'unverified'].includes(work.timingStatus)) {
    risks.push({ code: 'timing_status_unknown', severity: 'blocking',
      message: '旧版校时缺少 confirmedTimingHash 或状态不明，仅允许只读比较，禁止直接保存。' });
  }
  if (masterValid && Number.isSafeInteger(master?.trackVersion) && master.trackVersion > 1) {
    risks.push({ code: 'track_version_changed', severity: 'warning',
      message: `当前主轨为第 ${master.trackVersion} 版（trackVersion=${master.trackVersion}），请确认新 SRT 对应同一换轨后音轨（fileId=${master.fileId}，${master.durationMs} ms）。` });
  }
  if (rows.length !== scriptLines.length) {
    risks.push({ code: 'line_count_mismatch', severity: 'blocking',
      message: `字幕 ${rows.length} 条，定稿 ${scriptLines.length} 行，条数不一致。` });
  }
  if (textMismatchCount > 0) {
    risks.push({ code: 'text_mismatch', severity: 'blocking',
      message: `共 ${textMismatchCount} 行存在错字、标点、顺序或长度问题。` });
  }
  if (timingConflictCount > 0) {
    risks.push({ code: 'timing_conflict', severity: 'blocking',
      message: `共 ${timingConflictCount} 行存在时间重叠、倒序、无效或超出主轨。` });
  }

  const canSaveDraft = masterValid &&
    work.confirmedTimingHash === null &&
    ['empty', 'unverified'].includes(work.timingStatus) &&
    rows.length === scriptLines.length &&
    scriptLines.length > 0 &&
    issueCount === 0 &&
    !risks.some(r => r.severity === 'blocking');

  if (existingCues.length > 0 && timingChangedCount > 0 && canSaveDraft) {
    risks.push({ code: 'overwrites_existing_timing', severity: 'warning',
      message: `将改动未确认草稿中 ${timingChangedCount} 句已有校时（含可能的手改时间），保存前请逐句核对。` });
  }

  const summary = {
    scriptLines: scriptLines.length,
    existingCues: existingCues.length,
    importedCues: rows.length,
    changedCount,
    timingChangedCount,
    addedCount,
    removedCount,
    unchangedCount,
    textMismatchCount,
    timingConflictCount,
    issueCount,
    riskCount: risks.length,
  };
  return { canSaveDraft, summary, risks, items };
}

export async function runSrt(client,command,workId,options) {
  const save = command==='save-srt';
  const compare = command==='compare-srt';
  if (save) check(options.saveDraft===true,'请先预检，明确保存需 --save-draft。');
  const read = async () => (await client.getWork(workId)).work;
  const work = await read();
  const master = work?.mv?.master ?? null;
  const {voice,subtitles} = work?.audioMaster ?? {};
  const baseValid = work?.id===workId && work.subType==='mv' && !work.demo?.enabled && work.mv?.version==='mv-v5.1' &&
    work.pipelineBinding?.pipelineId==='mv_song_v1' && Number.isSafeInteger(work.revision) &&
    Boolean(subtitles?.scriptText?.trim()) && Array.isArray(subtitles.cues);
  const hasVoiceTrack = Boolean(voice?.file?.fileId && validDuration(voice?.durationMs));
  const masterAdopted = Boolean(master?.fileId || master?.type || Number.isSafeInteger(master?.trackVersion));
  const masterValid = masterAdopted
    ? Boolean(master?.type==='song' && master.fileId && voice?.file?.fileId===master.fileId &&
        master.durationMs===voice.durationMs && validDuration(master.durationMs) &&
        Number.isSafeInteger(master.trackVersion))
    : hasVoiceTrack;
  check(baseValid && (compare || masterValid),'请核对 V5 音乐 MV、已采用的人声主轨（或 upload-audio --kind voice 上传的歌曲）与定稿。');
  const trackDurationMs = masterValid ? (master?.durationMs ?? voice.durationMs) : 0;
  const scriptLines = parseScriptLines(subtitles.scriptText);
  const lines = scriptLines.map(entry => entry.text);
  const info = {workId,revision:work.revision,master,timingStatus:work.timingStatus};
  if (command==='export-srt') {
    validate(subtitles.cues,lines,trackDurationMs);
    const content = subtitles.cues.map((c,i)=>`${i+1}\n${time(c.startMs)} --> ${time(c.endMs)}\n${c.text}\n`).join('\n');
    await writeFile(options.out,content,{flag:'wx',mode:0o600});
    return {...info,count:subtitles.cues.length,out:options.out};
  }
  const rows = parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(options.file)));
  if (compare) {
    const durationMs = masterValid ? trackDurationMs
      : validDuration(voice?.durationMs) ? voice.durationMs
      : validDuration(master?.durationMs) ? master.durationMs : 0;
    const diff = buildSrtDiff({ work, master, voice, masterValid, scriptLines, existingCues: subtitles.cues, rows, durationMs });
    return {
      readOnly: true,
      writeCount: 0,
      directOverwriteAllowed: false,
      ...info,
      voiceSha256: voice?.file?.sha256 ?? null,
      ...diff,
    };
  }
  // Older first-manual writes can auto-confirm when the hash is absent.
  check(work.confirmedTimingHash===null && ['empty','unverified'].includes(work.timingStatus),
    '仅允许未确认草稿。已确认、待复核或旧版校时状态不明时停止；如需只读比对请改用 compare-srt。');
  validate(rows,lines,trackDurationMs);
  if (subtitles.cues.length) validate(subtitles.cues,lines,trackDurationMs);
  const digest = createHash('sha256').update(JSON.stringify([info,voice.file.sha256,subtitles,rows])).digest('hex');
  const preview = {...info,digest,count:rows.length,startMs:rows[0].startMs,endMs:rows.at(-1).endMs};
  if (!save) {
    const diff = buildSrtDiff({ work, master, voice, masterValid: true, scriptLines, existingCues: subtitles.cues, rows, durationMs: trackDurationMs });
    return {...preview,times:rows.map(({startMs,endMs},i)=>({line:i+1,startMs,endMs})),...diff};
  }
  check(options.revision===work.revision && options.digest===digest,'作品、主轨或字幕已变化，请重新预检。');
  const cues = rows.map(({startMs,endMs,text},i)=>({
    ...(subtitles.cues[i] ?? {id:'cue_'+randomUUID().replaceAll('-',''),text}),startMs,endMs,
  }));
  await client.patchWork(workId,work.revision,{audioMaster:{subtitles:{cues}}});
  const after = await read();
  check(after?.id===workId && after.revision===work.revision+1 && after.timingStatus==='unverified' &&
    after.confirmedTimingHash===null && isDeepStrictEqual(after.mv?.master ?? null,master ?? null) &&
    isDeepStrictEqual(after.audioMaster.voice,voice) && isDeepStrictEqual(after.audioMaster.subtitles,{...subtitles,cues}),
    '保存后回读不一致，请先用 get-work 核对，不要重复提交。');
  return {...preview,revision:after.revision,timingStatus:after.timingStatus};
}
