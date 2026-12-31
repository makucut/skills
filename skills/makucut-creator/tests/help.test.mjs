import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const home = mkdtempSync(join(tmpdir(), 'creator-help-'));
after(() => rmSync(home, { recursive: true, force: true }));
const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const guard = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = () => process.exit(90)');
function help(...args) {
  const result = spawnSync(process.execPath, [
    process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission', '--allow-fs-read=' + scripts, '--import', guard,
    join(scripts, 'makucut.mjs'), ...args,
  ], { cwd: home, env: { HOME: home, MAKUCUT_LIVE_TESTS: '0' }, encoding: 'utf8', timeout: 5000 });
  assert.deepEqual(readdirSync(home), []);
  assert.equal(result.error, undefined);
  return result;
}

test('overview and every listed command work without config, credentials, fetch or writes', () => {
  const { stdout, status } = help('--help');
  assert.equal(status, 0);
  assert.match(stdout, /<command> --help/);
  const commands = new Set(Array.from(stdout.matchAll(/^  ([a-z][a-z0-9-]+)(?: |$)/gm), m => m[1]));
  commands.delete('node');
  assert.equal(commands.size, 80);
  assert.ok(commands.has('download-media'));
  for (const name of commands) {
    const page = help(name, '--help');
    assert.equal(page.status, 0, name + page.stderr);
    assert.ok(page.stdout.startsWith('Makucut Creator · ' + name + '\n'), name);
    assert.doesNotMatch(page.stdout, /Environment:|Creation workflows:/);
  }
});

test('quote and download-media help examples do not duplicate the command name', () => {
  const quoteHelp = help('quote', '--help');
  assert.equal(quoteHelp.status, 0);
  assert.match(quoteHelp.stdout, /示例\s+.* quote --json '\{"capability":"music","count":1\}' --output json/);
  assert.doesNotMatch(quoteHelp.stdout, /\bquote quote\b/);

  const downloadHelp = help('download-media', '--help');
  assert.equal(downloadHelp.status, 0);
  assert.match(downloadHelp.stdout, /示例\s+.* download-media --work-id wrk_demo0001 --file fil_demo0001\.mp3 --out \.\/song\.mp3/);
  assert.doesNotMatch(downloadHelp.stdout, /\bdownload-media download-media\b/);
});

test('upload-audio help documents direct write boundaries, safety checks and recovery without invented flags', () => {
  const result = help('upload-audio', '--help', '--output', 'json');
  assert.equal(result.status, 0, result.stderr);
  const page = JSON.parse(result.stdout);
  assert.equal(page.ok, true);
  assert.equal(page.command, 'help');
  const text = page.data;

  for (const section of ['前提', '参数', '示例', '影响', '费用', '失败', '下一步']) {
    assert.ok(text.includes(section), `missing section: ${section}`);
  }
  assert.match(text, /node "\$\{SKILL_DIR\}\/scripts\/makucut\.mjs" upload-audio --work-id "\$W" --kind voice --revision "\$REV" --file \.\/master\.wav/);
  assert.doesNotMatch(text, /\bupload-audio upload-audio\b/);

  // Positive: direct write vs candidate flow, preflight/consent/read-back/no blind retry
  assert.match(text, /voice[\s\S]*bgm/);
  assert.match(text, /直接写入/);
  assert.match(text, /upload-recording/);
  assert.match(text, /adopt-recording --confirm/);
  assert.match(text, /核对目标[\s\S]*已有内容[\s\S]*明确同意/);
  assert.match(text, /409[\s\S]*超时[\s\S]*禁止盲目重传[\s\S]*get-work/);
  assert.match(text, /直写后用 get-work 核对对应的 audioMaster\.voice 或 audioMaster\.bgm.*fileId.*revision/);
  assert.match(text, /时长以实际回执字段为准/);
  assert.match(text, /list-recordings 仅读取 MV master\/recordings（不能验证 BGM），仅候选流程使用/);
  assert.match(text, /0 平台积分/);

  // Negative: no generic get-work / list-recordings pairing, invented CLI flags or fixed credit charges
  assert.doesNotMatch(text, /get-work\s*\/\s*list-recordings/);
  assert.doesNotMatch(text, /--idempotency-key|--slot|--overwrite/);
  assert.doesNotMatch(text, /upload-audio[^\n]*--confirm/);
  assert.doesNotMatch(text, /[1-9]\d* 平台积分/);
  assert.deepEqual(readdirSync(home), []);
});

test('the two MV paths give actionable instructions and consistent JSON help', () => {
  for (const [name, marker] of Object.entries({
    connect: /whoami/, 'create-work': /mv_song_v1/, state: /get-work/,
    'mv-presets': /lighting/, 'preflight-table': /changeDigest/,
    'upload-recording': /instrumental/, 'list-recordings': /origin/,
    'connection-status': /GET \/api\/v1\/me/, 'upload-shot': /endFrame/,
    'generate-music': /confirmPlatform=true/, 'generate-audio': /needs_platform_confirmation/,
    'preview-recording': /SHA-256/, 'adopt-recording': /trackVersion/,
    'compare-srt': /startDeltaMs/, 'reference-prompts': /可改.*回传/,
  })) {
    const result = help(name, '--help', '--output', 'json');
    assert.equal(result.status, 0);
    const page = JSON.parse(result.stdout);
    assert.equal(page.ok, true);
    assert.equal(page.command, 'help');
    assert.match(page.data, marker);
    for (const section of ['前提','参数','示例','影响','费用','失败','下一步']) assert.ok(page.data.includes(section), name + section);
    assert.ok(page.data.includes('node "${SKILL_DIR}/scripts/makucut.mjs" ' + name));
  }
  assert.match(help('help', 'preview-recording').stdout, /不换轨/);
  assert.match(help('adopt-recording', '--confirm', '-h').stdout, /清空字幕/);
  const upload = help('upload-recording', '--file', './missing', '--help').stdout;
  assert.match(upload, /不换轨/);
  assert.match(upload, /MP3.*M4A.*MP4.*WAV.*OGG.*WebM.*20 MiB.*10 分钟.*600 秒/);
  assert.match(upload, /413.*保留草稿/);
});

test('published instructions use current quotes and omit speculative contracts', () => {
  for (const file of ['SKILL.md', 'references/work-format.md']) {
    const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /proposed\s+contract|\b[1-9]\d* (?:creative-script |platform )?credits?\b/i);
    assert.match(text, /finalCredits/);
  }
});

test('nine editing guides keep an existing nine-unit work scoped to unit seven', () => {
  const expectations = {
    'export-table': /其他八单元.*--scope units/s,
    'apply-table': /preflight-table.*changeDigest.*第 7 单元/s,
    'estimate-shots': /只读估算.*不建镜头/s,
    'generate-shots': /quote.*storyboard_only.*frames_only/s,
    'patch-unit': /--unit-id.*不建新单元/s,
    'upload-asset': /assetId.*素材卡/s,
    'preview-manifest': /只读预演清单/s,
    'split-shots': /空 --unit-id.*省略/s,
    'split-units': /replaceExisting.*重建全部单元/s,
  };
  for (const [name, marker] of Object.entries(expectations)) {
    const result = help(name, '--help', '--output', 'json');
    assert.equal(result.status, 0, name + result.stderr);
    const page = JSON.parse(result.stdout);
    assert.equal(page.ok, true);
    assert.match(page.data, marker, name);
    if (['generate-shots', 'split-shots', 'split-units'].includes(name)) {
      assert.match(page.data, /费用 .*有效报价.*finalCredits.*确认/, name);
      assert.doesNotMatch(page.data, /[1-9]\d* 平台积分/, name);
    }
    for (const section of ['前提','参数','示例','影响','费用','失败','下一步']) {
      assert.ok(page.data.includes(section), name + section);
    }
    assert.ok(page.data.includes('node "${SKILL_DIR}/scripts/makucut.mjs" ' + name));
    assert.deepEqual(readdirSync(home), []);
  }
});

test('unknown help fails explicitly without running a command or printing untrusted input', () => {
  const unknown = 'clearly-missing-mv-command';
  assert.match(help(unknown).stderr, /本版不支持/);
  const text = help(unknown, '--help');
  assert.equal(text.status, 1);
  assert.match(text.stderr, /本版不支持.*--help/);
  const result = help('help', unknown, '--output', 'json');
  assert.equal(result.status, 1);
  const page = JSON.parse(result.stdout);
  assert.equal(page.ok, false);
  assert.equal(page.error.code, 'UNKNOWN_COMMAND');
  assert.match(page.error.message, /--help/);
  assert.ok(!result.stdout.includes(unknown));
});

test('help documents ok vs connected/authenticated and needs_local_text bridge', () => {
  assert.match(help('connection-status', '--help').stdout, /connected/);
  assert.match(help('whoami', '--help').stdout, /authenticated/);
  assert.match(help('generate-outline', '--help').stdout, /needs_local_text.*basic-text.*--local-result-file/);
  assert.match(help('split-shots', '--help').stdout, /needs_local_text.*basic-text.*--local-result-file/);
  assert.match(help('render-shot-frames', '--help').stdout, /--no-wait.*run --once --work-id/);
});

test('poster source and aspect conflicts fail before HTTP',async()=>{
  const {createMakucutClient}=await import('../scripts/makucut-client.mjs');
  const client=createMakucutClient({token:'mc_dlg_fake',fetchImpl:()=>assert.fail('unexpected request')});
  for(const opts of [{file:'pic',clear:'upload'},{shotId:'shot',frame:'videoClip'},{clear:'all'},{}])
    await assert.rejects(client.setPoster('work','9:16',opts),/poster source/);
  await assert.rejects(client.setPoster('work','1:1',{file:'pic'}),/poster source/);
});
