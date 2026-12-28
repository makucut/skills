import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';

import {
  SUBTITLE_STRIP_HEIGHT,
  buildAudioFilterGraph,
  detectUnicodeTextRenderer,
  encodeRgbaPng,
  formatTimecode,
  hasNonAscii,
  parseSrtCues,
  planReviewTimeline,
  readZipEntries,
  renderReviewMp4FromPack,
  renderSubtitleStripPng,
  renderTopHudPng,
  renderWatermarkPng,
  videoSizeForAspectRatio,
} from '../scripts/makucut-review-mp4.mjs';

function crc32Simple(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildTestZip(entries, { deflate = false } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const compressed = deflate ? deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;
    const crc = crc32Simple(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function pngDimensions(buf) {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('readZipEntries parses stored and deflated entries and rejects path traversal', () => {
  const zipStored = buildTestZip([{ name: 'hello.txt', content: 'world' }], { deflate: false });
  const stored = readZipEntries(zipStored);
  assert.equal(stored.get('hello.txt').toString('utf8'), 'world');

  const zipDeflated = buildTestZip([{ name: 'sub/a.json', content: '{"ok":true}' }], { deflate: true });
  const deflated = readZipEntries(zipDeflated);
  assert.equal(deflated.get('sub/a.json').toString('utf8'), '{"ok":true}');

  const unsafeZip = buildTestZip([{ name: '../escape.txt', content: 'bad' }]);
  assert.throws(() => readZipEntries(unsafeZip), /Unsafe zip entry path/);
});

test('planReviewTimeline supports 9:16, 16:9, 1:1, mixed media, and SRT cues', () => {
  assert.deepEqual(videoSizeForAspectRatio('9:16'), { width: 720, height: 1280 });
  assert.deepEqual(videoSizeForAspectRatio('16:9'), { width: 1280, height: 720 });
  assert.deepEqual(videoSizeForAspectRatio('1:1'), { width: 720, height: 720 });

  const srt = `1\n00:00:00,200 --> 00:00:01,800\nFirst line\n\n2\n00:00:02,000 --> 00:00:03,500\nSecond line\n`;
  assert.equal(parseSrtCues(srt).length, 2);

  const manifest = {
    schemaVersion: 1,
    workId: 'wrk_test1',
    sourceRevision: 3,
    aspectRatio: '16:9',
    audioMix: {
      voicePath: 'audio/voice.wav',
      voiceSegments: [],
      bgmPath: 'audio/bgm.wav',
      bgmVolume: 30,
      bgmFadeInMs: 200,
      bgmFadeOutMs: 400,
    },
    shots: [
      { unitId: 'uni_1', shotId: 'sht_2', order: 1, startMs: 1500, endMs: 3500, artifactPath: 'renders/sht_2.mp4' },
      { unitId: 'uni_1', shotId: 'sht_1', order: 0, startMs: 0, endMs: 1500, artifactPath: 'renders/sht_1.png' },
    ],
  };

  const plan = planReviewTimeline(manifest, srt, { watermark: 'CLIENT REVIEW', fps: 15 });
  assert.deepEqual(plan.size, { width: 1280, height: 720 });
  assert.equal(plan.totalDurationMs, 3500);
  assert.equal(plan.shots[0].shotId, 'sht_1');
  assert.equal(plan.shots[0].mediaType, 'image');
  assert.equal(plan.shots[1].shotId, 'sht_2');
  assert.equal(plan.shots[1].mediaType, 'video');
  assert.equal(plan.cues.length, 2);

  const noSubPlan = planReviewTimeline(manifest, srt, { subtitles: false });
  assert.equal(noSubPlan.cues.length, 0);
});

test('pure-Node PNG overlays render valid RGBA PNGs without external dependencies', () => {
  const wm = renderWatermarkPng(720, 1280, 'MAKUCUT 审片预览');
  assert.deepEqual(pngDimensions(wm), { width: 720, height: 1280 });

  const hud = renderTopHudPng(720, 'SHOT #01/02 sht_1', formatTimecode(12340));
  assert.deepEqual(pngDimensions(hud), { width: 720, height: 52 });
  assert.equal(formatTimecode(12340), '00:00:12.3');

  const sub = renderSubtitleStripPng(720, 'Line one\nLine two', 1);
  assert.deepEqual(pngDimensions(sub), { width: 720, height: SUBTITLE_STRIP_HEIGHT });

  const bilingual = parseSrtCues('1\n00:00:00,000 --> 00:00:02,000\n巴山夜雨涨秋池\nWhen autumn rain fills the pool\n');
  assert.equal(bilingual.length, 1);
  assert.equal(bilingual[0].text, '巴山夜雨涨秋池\nWhen autumn rain fills the pool');
  assert.equal(hasNonAscii(bilingual[0].text), true);

  const blank = encodeRgbaPng(4, 4, Buffer.alloc(64));
  assert.deepEqual(pngDimensions(blank), { width: 4, height: 4 });
});

test('buildAudioFilterGraph mixes voice, voiceSegments, and bgm cleanly', () => {
  const graph = buildAudioFilterGraph(
    [
      { inputIdx: 3, kind: 'voice' },
      { inputIdx: 4, kind: 'segment', startMs: 500, durationMs: 1200, sourceOffsetMs: 0, volume: 100 },
      { inputIdx: 5, kind: 'bgm' },
    ],
    4000,
    { bgmVolume: 25, bgmFadeInMs: 300, bgmFadeOutMs: 500 },
  );
  assert.ok(graph);
  assert.match(graph.filterComplex, /adelay=500\|500/);
  assert.match(graph.filterComplex, /volume=0\.25/);
  assert.match(graph.filterComplex, /amix=inputs=3:duration=longest:normalize=0/);
});

test('CLI export-review-mp4 --help and --pack --dry-run --force-overlay run offline without credentials', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'makucut-review-cli-'));
  try {
    const manifest = {
      schemaVersion: 1,
      workId: 'wrk_offline01',
      sourceRevision: 2,
      aspectRatio: '9:16',
      audioMix: { voicePath: null, voiceSegments: [], bgmPath: null, bgmVolume: 30, bgmFadeInMs: 0, bgmFadeOutMs: 0 },
      shots: [{ unitId: 'uni_1', shotId: 'sht_1', order: 0, startMs: 0, endMs: 2000, artifactPath: null }],
    };
    const packPath = join(tempDir, 'pack.zip');
    await writeFile(
      packPath,
      buildTestZip([
        { name: 'render-manifest.json', content: JSON.stringify(manifest) },
        { name: 'subtitles.srt', content: '1\n00:00:00,000 --> 00:00:01,500\nLine 1\n' },
      ]),
    );

    const dry = await renderReviewMp4FromPack({
      packPath,
      outputPath: join(tempDir, 'out.mp4'),
      forceOverlay: true,
      dryRun: true,
    });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.overlayMode, 'png_overlay');
    assert.equal(dry.plan.shotCount, 1);
    assert.equal(dry.plan.cueCount, 1);
    const detectedRenderer = detectUnicodeTextRenderer();
    if (detectedRenderer) {
      assert.equal(dry.nonAsciiDropped, false);
      assert.equal(dry.unicodeRenderer, detectedRenderer.kind);
    } else {
      // Hosts without a Unicode/CJK renderer fall back to 5x7 ASCII and must report the drop.
      assert.equal(dry.nonAsciiDropped, true);
      assert.ok(dry.warnings.length >= 1);
    }
    if (process.platform === 'darwin') {
      assert.equal(detectedRenderer?.kind, 'swift');
    }

    const noRendererDry = await renderReviewMp4FromPack({
      packPath,
      outputPath: join(tempDir, 'out-no-unicode.mp4'),
      watermark: 'MAKUCUT 审片预览',
      forceOverlay: true,
      forceNoUnicodeRenderer: true,
      dryRun: true,
    });
    assert.equal(noRendererDry.unicodeRenderer, null);
    assert.equal(noRendererDry.nonAsciiDropped, true);
    assert.ok(noRendererDry.warnings.length >= 1);

    const cli = spawnSync(
      process.execPath,
      [
        join(import.meta.dirname, '../scripts/makucut.mjs'),
        'export-review-mp4',
        '--pack',
        packPath,
        '--out',
        join(tempDir, 'cli-out.mp4'),
        '--force-overlay',
        '--dry-run',
        '--output',
        'json',
      ],
      { encoding: 'utf8', env: { ...process.env, MAKUCUT_BASE_URL: '', MAKUCUT_TOKEN: '' } },
    );
    assert.equal(cli.status, 0, cli.stderr);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.data.overlayMode, 'png_overlay');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('preserves end frames and mixes timed effects on the render clock', () => {
  const cue = { startMs:500, durationMs:1200, fadeInMs:200, fadeOutMs:200, volume:0.3, loop:true };
  const plan = planReviewTimeline({schemaVersion:1, shots:[{startMs:0,endMs:3000,artifactPath:'a.png',endFramePath:'b.png'}],
    audioMix:{soundEffects:[cue]}});
  assert.equal(plan.shots[0].endFramePath,'b.png');
  assert.deepEqual(plan.audioMix.soundEffects,[cue]);
  const effect = {...cue, kind:'sfx', inputIdx:1};
  const graph = buildAudioFilterGraph([{kind:'voice',inputIdx:0},effect],3000,plan.audioMix);
  assert.match(graph.filterComplex,/volume=0.3,afade=t=in:d=0.2,afade=t=out:st=1:d=0.2,adelay=500/);
  assert.match(graph.filterComplex,/amix=inputs=2/);
  assert.throws(()=>buildAudioFilterGraph([{...effect,volume:2}],3000,{}),/Invalid sound/);
});
