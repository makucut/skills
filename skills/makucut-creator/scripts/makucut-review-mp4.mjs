#!/usr/bin/env node
/**
 * Local/non-Cloud-Run lightweight 720p review MP4 exporter for Makucut.
 *
 * Reads a `video-pack.zip` (`render-manifest.json`, optional `subtitles.srt`,
 * shot images/clips, and voice/bgm/sfx audio) and renders a 720p H.264 + AAC
 * `faststart` MP4 with:
 *   - Diagonal + corner review watermark
 *   - Top shot badge & real-time timecode HUD
 *   - Optional bottom subtitle bar
 *   - Mixed voice/BGM/SFX audio
 *
 * Falls back cleanly to pure-Node PNG `overlay` + `concat` streams when the host
 * `ffmpeg` binary lacks `drawtext` / `libfreetype` (e.g. Homebrew minimal builds).
 *
 * Never runs inside Cloud Run API; enforces single-active ffmpeg execution.
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { deflateSync, inflateRawSync } from 'node:zlib';

const DEFAULT_WATERMARK = 'MAKUCUT 审片预览';
const DEFAULT_ASCII_WATERMARK = 'MAKUCUT REVIEW';
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);

// Single-active ffmpeg mutex within this process.
let ffmpegQueue = Promise.resolve();
export function withSingleFfmpeg(fn) {
  const next = ffmpegQueue.then(fn, fn);
  ffmpegQueue = next.catch(() => {});
  return next;
}

// ============================================================================
// Pure-Node ZIP Reader (stored=0 & deflate=8)
// ============================================================================

export function readZipEntries(zipBuffer) {
  const buf = Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer);
  if (buf.byteLength < 22) {
    throw new Error('Invalid video-pack.zip: file too small.');
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.byteLength - 65557);
  for (let i = buf.byteLength - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid video-pack.zip: End of Central Directory not found.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > buf.byteLength || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Invalid video-pack.zip: corrupt Central Directory header.');
    }
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (name.startsWith('/') || name.split('/').includes('..')) {
      throw new Error(`Unsafe zip entry path rejected: ${name}`);
    }
    if (localHeaderOffset + 30 > buf.byteLength || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid zip local header for entry: ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (method === 0) {
      data = Buffer.from(compressed);
    } else if (method === 8) {
      data = inflateRawSync(compressed);
    } else {
      throw new Error(`Unsupported zip compression method ${method} for ${name}`);
    }
    entries.set(name, data);
  }
  return entries;
}

// ============================================================================
// Pure-Node PNG Encoder & Crisp 5x7 Bitmap Font (zero dependencies)
// ============================================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function encodeRgbaPng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 3 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// 5x7 bitmap font (5 columns, 7 rows; each entry is 7 5-bit row masks)
const FONT_5X7 = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '"': [10, 10, 0, 0, 0, 0, 0],
  '#': [10, 31, 10, 10, 31, 10, 0],
  '%': [25, 26, 4, 4, 11, 19, 0],
  '&': [12, 18, 20, 8, 21, 18, 13],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '*': [0, 4, 21, 14, 21, 4, 0],
  '+': [0, 4, 4, 31, 4, 4, 0],
  ',': [0, 0, 0, 0, 4, 4, 8],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [31, 2, 4, 6, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  ':': [0, 12, 12, 0, 12, 12, 0],
  ';': [0, 12, 12, 0, 12, 4, 8],
  '<': [2, 4, 8, 16, 8, 4, 2],
  '=': [0, 0, 31, 0, 31, 0, 0],
  '>': [8, 4, 2, 1, 2, 4, 8],
  '?': [14, 17, 1, 2, 4, 0, 4],
  '@': [14, 17, 23, 21, 23, 16, 14],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '[': [14, 8, 8, 8, 8, 8, 14],
  ']': [14, 2, 2, 2, 2, 2, 14],
  _: [0, 0, 0, 0, 0, 0, 31],
  '|': [4, 4, 4, 4, 4, 4, 4],
};

function blendPixel(rgba, width, height, x, y, r, g, b, a) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= width || py >= height || a <= 0) return;
  const idx = (py * width + px) * 4;
  const srcA = a / 255;
  const dstA = rgba[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  rgba[idx] = Math.round((r * srcA + rgba[idx] * dstA * (1 - srcA)) / outA);
  rgba[idx + 1] = Math.round((g * srcA + rgba[idx + 1] * dstA * (1 - srcA)) / outA);
  rgba[idx + 2] = Math.round((b * srcA + rgba[idx + 2] * dstA * (1 - srcA)) / outA);
  rgba[idx + 3] = Math.round(outA * 255);
}

function fillRect(rgba, width, height, rx, ry, rw, rh, r, g, b, a) {
  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(width, Math.ceil(rx + rw));
  const y1 = Math.min(height, Math.ceil(ry + rh));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      blendPixel(rgba, width, height, x, y, r, g, b, a);
    }
  }
}

export function toAsciiLabel(text, fallback = DEFAULT_ASCII_WATERMARK) {
  const upper = String(text ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .toUpperCase();
  let ascii = '';
  for (const ch of upper) {
    if (Object.hasOwn(FONT_5X7, ch)) {
      ascii += ch;
    } else if (ch >= 'a' && ch <= 'z') {
      ascii += ch.toUpperCase();
    }
  }
  const normalized = ascii.replace(/\s+/g, ' ').trim();
  return normalized || fallback;
}

function drawBitmapText(rgba, width, height, text, startX, startY, scale, color, angleRad = 0) {
  const label = toAsciiLabel(text, '');
  if (!label) return;
  const [r, g, b, a] = color;
  const cos = angleRad === 0 ? 1 : Math.cos(angleRad);
  const sin = angleRad === 0 ? 0 : Math.sin(angleRad);
  const step = 6 * scale;

  for (let i = 0; i < label.length; i += 1) {
    const glyph = FONT_5X7[label[i]] ?? FONT_5X7[' '];
    const gx = i * step;
    for (let row = 0; row < 7; row += 1) {
      const mask = glyph[row];
      for (let col = 0; col < 5; col += 1) {
        if ((mask & (1 << (4 - col))) === 0) continue;
        for (let sy = 0; sy < scale; sy += 1) {
          for (let sx = 0; sx < scale; sx += 1) {
            const lx = gx + col * scale + sx;
            const ly = row * scale + sy;
            const px = angleRad === 0 ? startX + lx : startX + lx * cos - ly * sin;
            const py = angleRad === 0 ? startY + ly : startY + lx * sin + ly * cos;
            blendPixel(rgba, width, height, px, py, r, g, b, a);
          }
        }
      }
    }
  }
}

export function renderWatermarkPng(width, height, watermarkText) {
  const rgba = Buffer.alloc(width * height * 4);
  const asciiWatermark = toAsciiLabel(watermarkText, DEFAULT_ASCII_WATERMARK);
  const label = asciiWatermark.includes('REVIEW') ? asciiWatermark : `${asciiWatermark} REVIEW`;
  const scale = width >= 1000 ? 3 : 2;
  const angle = -0.42; // ~ -24 deg
  const stepX = Math.max(260, label.length * 6 * scale + 110);
  const stepY = 180;

  for (let y = -height * 0.2; y < height * 1.2; y += stepY) {
    for (let x = -width * 0.3; x < width * 1.3; x += stepX) {
      drawBitmapText(rgba, width, height, label, x + 2, y + 2, scale, [0, 0, 0, 48], angle);
      drawBitmapText(rgba, width, height, label, x, y, scale, [255, 255, 255, 58], angle);
    }
  }

  // Top-right review badge below the 52px top HUD (avoids bottom subtitle bar)
  const cornerLabel = label.slice(0, 22);
  const cornerScale = 2;
  const badgeW = cornerLabel.length * 6 * cornerScale + 20;
  const badgeH = 7 * cornerScale + 14;
  const bx = width - badgeW - 14;
  const by = 64;
  fillRect(rgba, width, height, bx, by, badgeW, badgeH, 12, 14, 20, 165);
  drawBitmapText(rgba, width, height, cornerLabel, bx + 10, by + 7, cornerScale, [245, 245, 245, 230], 0);

  return encodeRgbaPng(width, height, rgba);
}

export function formatTimecode(ms) {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const tenths = Math.floor((clamped % 1000) / 100);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

export function renderTopHudPng(width, shotLabel, timecodeLabel) {
  const height = 52;
  const rgba = Buffer.alloc(width * height * 4);
  fillRect(rgba, width, height, 0, 0, width, height, 10, 12, 18, 178);
  fillRect(rgba, width, height, 0, height - 2, width, 2, 255, 255, 255, 45);

  const scale = 2;
  drawBitmapText(rgba, width, height, shotLabel, 14, 18, scale, [255, 255, 255, 240], 0);

  const tcText = `TC ${timecodeLabel}`;
  const tcWidth = tcText.length * 6 * scale;
  drawBitmapText(rgba, width, height, tcText, Math.max(14, width - tcWidth - 14), 18, scale, [255, 224, 102, 245], 0);

  return encodeRgbaPng(width, height, rgba);
}

export const SUBTITLE_STRIP_HEIGHT = 84;

function splitAsciiLines(text, maxChars = 44) {
  const rawLines = String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const out = [];
  for (const line of rawLines) {
    if (line.length <= maxChars) {
      out.push(line);
    } else {
      out.push(line.slice(0, maxChars), line.slice(maxChars, maxChars * 2 - 3) + (line.length > maxChars * 2 - 3 ? '...' : ''));
    }
    if (out.length >= 2) break;
  }
  return out.slice(0, 2);
}

export function renderSubtitleStripPng(width, text, cueIndex) {
  const height = SUBTITLE_STRIP_HEIGHT;
  const rgba = Buffer.alloc(width * height * 4);
  if (!text) return encodeRgbaPng(width, height, rgba);

  fillRect(rgba, width, height, 16, 6, width - 32, height - 12, 8, 10, 14, 190);
  const rawLines = splitAsciiLines(text, 44);
  const lines = rawLines.map((l, idx) =>
    toAsciiLabel(l, idx === 0 ? `SUB #${String(cueIndex).padStart(2, '0')}` : ''),
  ).filter(Boolean);
  if (lines.length === 0) lines.push(`SUB #${String(cueIndex).padStart(2, '0')}`);

  const scale = 2;
  const lineHeight = 24;
  const totalTextH = lines.length * 14 + (lines.length - 1) * (lineHeight - 14);
  const startY = Math.floor((height - totalTextH) / 2);
  for (let i = 0; i < lines.length; i += 1) {
    const display = lines[i].length > 44 ? `${lines[i].slice(0, 41)}...` : lines[i];
    const textW = display.length * 6 * scale;
    const startX = Math.max(24, Math.floor((width - textW) / 2));
    drawBitmapText(rgba, width, height, display, startX, startY + i * lineHeight, scale, [255, 255, 255, 245], 0);
  }
  return encodeRgbaPng(width, height, rgba);
}

export function renderPlaceholderFramePng(width, height, shotLabel) {
  const rgba = Buffer.alloc(width * height * 4);
  fillRect(rgba, width, height, 0, 0, width, height, 24, 28, 36, 255);
  const scale = 3;
  const text = toAsciiLabel(shotLabel, 'PENDING SHOT');
  const tw = text.length * 6 * scale;
  drawBitmapText(
    rgba,
    width,
    height,
    text,
    Math.max(16, Math.floor((width - tw) / 2)),
    Math.floor(height / 2) - 10,
    scale,
    [200, 210, 225, 255],
    0,
  );
  return encodeRgbaPng(width, height, rgba);
}

// ============================================================================
// SRT & Manifest Planning
// ============================================================================

export function parseSrtCues(srtText) {
  const blocks = String(srtText ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const timingIdx = lines[0].includes('-->') ? 0 : 1;
    const match = lines[timingIdx]?.match(
      /^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/,
    );
    if (!match) continue;
    const toMs = (h, m, s, ms) =>
      Number(h) * 3_600_000 + Number(m) * 60_000 + Number(s) * 1000 + Number(ms);
    const startMs = toMs(match[1], match[2], match[3], match[4]);
    const endMs = toMs(match[5], match[6], match[7], match[8]);
    if (endMs <= startMs) continue;
    cues.push({
      index: cues.length + 1,
      startMs,
      endMs,
      text: lines.slice(timingIdx + 1).join('\n'),
    });
  }
  return cues;
}

export function videoSizeForAspectRatio(aspectRatio) {
  switch (String(aspectRatio ?? '').trim()) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '1:1':
      return { width: 720, height: 720 };
    case '4:3':
      return { width: 960, height: 720 };
    case '3:4':
      return { width: 720, height: 960 };
    case '9:16':
    default:
      return { width: 720, height: 1280 };
  }
}

export function planReviewTimeline(manifest, srtText = '', options = {}) {
  if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.shots) || manifest.shots.length === 0) {
    throw new Error('Invalid render-manifest.json: expected schemaVersion 1 with at least one shot.');
  }

  const shots = manifest.shots
    .slice()
    .sort((a, b) => a.startMs - b.startMs || a.order - b.order)
    .map((shot, idx) => {
      const ext = extname(String(shot.artifactPath ?? '')).toLowerCase();
      return {
        index: idx + 1,
        unitId: shot.unitId,
        shotId: shot.shotId,
        startMs: shot.startMs,
        endMs: shot.endMs,
        durationMs: Math.max(100, shot.endMs - shot.startMs),
        artifactPath: shot.artifactPath ?? null,
        endFramePath: shot.endFramePath ?? null,
        mediaType: VIDEO_EXTS.has(ext) ? 'video' : 'image',
      };
    });

  const totalDurationMs = Math.max(...shots.map((s) => s.endMs));
  const size = videoSizeForAspectRatio(manifest.aspectRatio);
  const subtitlesEnabled = options.subtitles !== false;
  const cues = subtitlesEnabled && srtText ? parseSrtCues(srtText) : [];
  const audioMix = manifest.audioMix ?? {};

  return {
    workId: manifest.workId,
    sourceRevision: manifest.sourceRevision,
    aspectRatio: manifest.aspectRatio,
    size,
    totalDurationMs,
    fps: Number.isFinite(options.fps) && options.fps > 0 ? Math.min(30, Math.max(5, Math.round(options.fps))) : 15,
    watermarkText: String(options.watermark || DEFAULT_WATERMARK).trim() || DEFAULT_WATERMARK,
    shots,
    cues,
    audioMix: {
      voicePath: audioMix.voicePath ?? null,
      voiceOffsetMs: manifest.songClip?.startMs ?? 0,
      soundEffects: Array.isArray(audioMix.soundEffects) ? audioMix.soundEffects : [],
      voiceSegments: Array.isArray(audioMix.voiceSegments) ? audioMix.voiceSegments : [],
      bgmPath: audioMix.bgmPath ?? null,
      bgmVolume: typeof audioMix.bgmVolume === 'number' ? audioMix.bgmVolume : 35,
      bgmFadeInMs: typeof audioMix.bgmFadeInMs === 'number' ? audioMix.bgmFadeInMs : 0,
      bgmFadeOutMs: typeof audioMix.bgmFadeOutMs === 'number' ? audioMix.bgmFadeOutMs : 0,
    },
  };
}

// ============================================================================
// Process & Capability Helpers
// ============================================================================

export function resolveBinaryPath(preferred, fallbacks) {
  if (preferred && (preferred.includes('/') || preferred.includes('\\'))) {
    return preferred;
  }
  if (preferred) {
    for (const candidate of fallbacks) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return preferred;
}

function runProcess(command, args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => {
      stdout += c.toString();
    });
    child.stderr.on('data', (c) => {
      stderr += c.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolvePromise({ stdout, stderr });
      else reject(new Error(`${basename(command)} exited ${code}: ${stderr.trim() || stdout.trim()}`));
    });
  });
}

export async function detectFfmpegCapabilities(ffmpegPath) {
  const { stdout } = await runProcess(ffmpegPath, ['-hide_banner', '-filters']);
  return {
    hasDrawtext: /\bdrawtext\b/.test(stdout),
    hasOverlay: /\boverlay\b/.test(stdout),
    hasSubtitles: /\bsubtitles\b/.test(stdout),
  };
}

function escapeConcatPath(p) {
  return String(p).replace(/'/g, "'\\''");
}

function escapeDrawtext(text) {
  return String(text)
    .replace(/\r\n/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%')
    .replace(/\n/g, '\\n');
}

export function hasNonAscii(text) {
  return /[^\x00-\x7F]/.test(String(text ?? ''));
}

export function findCjkFontFile() {
  const candidates = [
    '/System/Library/Fonts/PingFang.ttc',
    '/System/Library/Fonts/STHeiti Light.ttc',
    '/System/Library/Fonts/STHeiti Medium.ttc',
    '/System/Library/Fonts/Supplemental/Songti.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function detectUnicodeTextRenderer({ forceNoUnicodeRenderer = false } = {}) {
  if (forceNoUnicodeRenderer) return null;
  if (process.platform === 'darwin' && existsSync('/usr/bin/swift')) {
    return { kind: 'swift', bin: '/usr/bin/swift' };
  }
  for (const rsvg of ['/opt/homebrew/bin/rsvg-convert', '/usr/local/bin/rsvg-convert', '/usr/bin/rsvg-convert']) {
    if (existsSync(rsvg)) return { kind: 'rsvg', bin: rsvg };
  }
  for (const py of ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3']) {
    if (!existsSync(py)) continue;
    const probe = spawnSync(py, ['-c', 'import PIL'], { stdio: 'ignore' });
    if (probe.status === 0) return { kind: 'pillow', bin: py };
  }
  return null;
}

const SWIFT_RENDER_SCRIPT = `
import AppKit
import Foundation

struct Spec: Decodable {
  struct Watermark: Decodable {
    let path: String
    let text: String
    let width: Int
    let height: Int
    let badgeY: Int
  }
  struct Subtitle: Decodable {
    let path: String
    let text: String
    let width: Int
    let height: Int
  }
  let watermark: Watermark?
  let subtitles: [Subtitle]
}

func makeBitmapContext(width: Int, height: Int) -> (NSBitmapImageRep, NSGraphicsContext) {
  let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: width,
    pixelsHigh: height,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: width * 4,
    bitsPerPixel: 32
  )!
  let baseCtx = NSGraphicsContext(bitmapImageRep: rep)!
  let cg = baseCtx.cgContext
  cg.translateBy(x: 0, y: CGFloat(height))
  cg.scaleBy(x: 1, y: -1)
  let ctx = NSGraphicsContext(cgContext: cg, flipped: true)
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = ctx
  return (rep, ctx)
}

func savePng(_ rep: NSBitmapImageRep, to path: String) throws {
  NSGraphicsContext.restoreGraphicsState()
  guard let data = rep.representation(using: .png, properties: [:]) else {
    throw NSError(domain: "MakucutOverlay", code: 1)
  }
  try data.write(to: URL(fileURLWithPath: path))
}

func cjkFont(size: CGFloat, weight: NSFont.Weight = .semibold) -> NSFont {
  if weight == .semibold || weight == .bold, let f = NSFont(name: "PingFangSC-Semibold", size: size) {
    return f
  }
  if let f = NSFont(name: "PingFangSC-Regular", size: size) {
    return f
  }
  return NSFont.systemFont(ofSize: size, weight: weight)
}

func renderWatermark(_ wm: Spec.Watermark) throws {
  let (rep, _) = makeBitmapContext(width: wm.width, height: wm.height)
  let fontSize: CGFloat = wm.width >= 1000 ? 24 : 18
  let font = cjkFont(size: fontSize, weight: .semibold)
  let shadowAttrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: NSColor(calibratedRed: 0, green: 0, blue: 0, alpha: 0.24),
  ]
  let fgAttrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: NSColor(calibratedRed: 1, green: 1, blue: 1, alpha: 0.25),
  ]
  let strShadow = NSAttributedString(string: wm.text, attributes: shadowAttrs)
  let strFg = NSAttributedString(string: wm.text, attributes: fgAttrs)
  let textSize = strFg.size()
  let stepX = max(260, Int(textSize.width) + 110)
  let stepY = 180

  if let cg = NSGraphicsContext.current?.cgContext {
    var y = -Int(Double(wm.height) * 0.2)
    while y < Int(Double(wm.height) * 1.2) {
      var x = -Int(Double(wm.width) * 0.3)
      while x < Int(Double(wm.width) * 1.3) {
        cg.saveGState()
        cg.translateBy(x: CGFloat(x), y: CGFloat(y))
        cg.rotate(by: -0.42)
        strShadow.draw(at: NSPoint(x: 2, y: 2))
        strFg.draw(at: NSPoint(x: 0, y: 0))
        cg.restoreGState()
        x += stepX
      }
      y += stepY
    }
  }

  // Top-right review badge below the 52px top HUD (avoids bottom subtitle bar)
  let badgeFont = cjkFont(size: 15, weight: .semibold)
  let badgeAttrs: [NSAttributedString.Key: Any] = [
    .font: badgeFont,
    .foregroundColor: NSColor(calibratedRed: 0.96, green: 0.96, blue: 0.96, alpha: 0.92),
  ]
  let badgeStr = NSAttributedString(string: wm.text, attributes: badgeAttrs)
  let bSize = badgeStr.size()
  let padX: CGFloat = 12
  let padY: CGFloat = 6
  let badgeRect = NSRect(
    x: CGFloat(wm.width) - bSize.width - padX * 2 - 14,
    y: CGFloat(wm.badgeY),
    width: bSize.width + padX * 2,
    height: bSize.height + padY * 2
  )
  NSColor(calibratedRed: 0.05, green: 0.06, blue: 0.09, alpha: 0.68).setFill()
  NSBezierPath(roundedRect: badgeRect, xRadius: 6, yRadius: 6).fill()
  badgeStr.draw(at: NSPoint(x: badgeRect.origin.x + padX, y: badgeRect.origin.y + padY))

  try savePng(rep, to: wm.path)
}

func renderSubtitle(_ sub: Spec.Subtitle) throws {
  let (rep, _) = makeBitmapContext(width: sub.width, height: sub.height)
  let trimmed = sub.text.trimmingCharacters(in: .whitespacesAndNewlines)
  if !trimmed.isEmpty {
    let boxRect = NSRect(x: 16, y: 4, width: CGFloat(sub.width - 32), height: CGFloat(sub.height - 8))
    NSColor(calibratedRed: 0.03, green: 0.04, blue: 0.06, alpha: 0.78).setFill()
    NSBezierPath(roundedRect: boxRect, xRadius: 8, yRadius: 8).fill()

    let para = NSMutableParagraphStyle()
    para.alignment = .center
    para.lineBreakMode = .byWordWrapping
    para.lineSpacing = 3
    let lineCount = trimmed.components(separatedBy: "\\n").count
    let fontSize: CGFloat = lineCount >= 2 ? 18 : 21
    let attrs: [NSAttributedString.Key: Any] = [
      .font: cjkFont(size: fontSize, weight: .semibold),
      .foregroundColor: NSColor(calibratedRed: 1, green: 1, blue: 1, alpha: 0.96),
      .paragraphStyle: para,
    ]
    let attrStr = NSAttributedString(string: trimmed, attributes: attrs)
    let innerRect = NSRect(x: 28, y: 8, width: CGFloat(sub.width - 56), height: CGFloat(sub.height - 16))
    let measured = attrStr.boundingRect(with: innerRect.size, options: [.usesLineFragmentOrigin, .usesFontLeading])
    let drawY = innerRect.origin.y + max(0, (innerRect.height - measured.height) / 2)
    attrStr.draw(with: NSRect(x: innerRect.origin.x, y: drawY, width: innerRect.width, height: innerRect.height), options: [.usesLineFragmentOrigin, .usesFontLeading])
  }
  try savePng(rep, to: sub.path)
}

let specUrl = URL(fileURLWithPath: CommandLine.arguments[1])
let specData = try Data(contentsOf: specUrl)
let spec = try JSONDecoder().decode(Spec.self, from: specData)
if let wm = spec.watermark { try renderWatermark(wm) }
for sub in spec.subtitles { try renderSubtitle(sub) }
`;

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function renderUnicodeOverlaysBatch(renderer, tempDir, spec) {
  if (renderer.kind === 'swift') {
    const scriptPath = join(tempDir, 'render-overlays.swift');
    const specPath = join(tempDir, 'overlay-spec.json');
    await writeFile(scriptPath, SWIFT_RENDER_SCRIPT, 'utf8');
    await writeFile(specPath, JSON.stringify(spec), 'utf8');
    await runProcess(renderer.bin, [scriptPath, specPath]);
    return;
  }

  if (renderer.kind === 'rsvg') {
    if (spec.watermark) {
      const { width, height, text, path, badgeY } = spec.watermark;
      const fontSize = width >= 1000 ? 24 : 18;
      const texts = [];
      for (let y = -Math.floor(height * 0.2); y < height * 1.2; y += 180) {
        for (let x = -Math.floor(width * 0.3); x < width * 1.3; x += 280) {
          texts.push(`<text x="${x}" y="${y}" transform="rotate(-24 ${x} ${y})" font-family="sans-serif" font-size="${fontSize}" font-weight="600" fill="rgba(255,255,255,0.24)">${escapeXml(text)}</text>`);
        }
      }
      const badgeW = Math.min(width - 28, Math.max(180, text.length * 16 + 24));
      const bx = width - badgeW - 14;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${texts.join('')}<rect x="${bx}" y="${badgeY}" width="${badgeW}" height="32" rx="6" fill="rgba(12,14,20,0.68)"/><text x="${bx + badgeW / 2}" y="${badgeY + 21}" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="600" fill="rgba(245,245,245,0.92)">${escapeXml(text)}</text></svg>`;
      const svgPath = join(tempDir, 'wm.svg');
      await writeFile(svgPath, svg, 'utf8');
      await runProcess(renderer.bin, ['-o', path, svgPath]);
    }
    for (let i = 0; i < spec.subtitles.length; i += 1) {
      const sub = spec.subtitles[i];
      const lines = String(sub.text ?? '').split('\n').filter(Boolean).slice(0, 2);
      const tSpans = lines.map((l, idx) =>
        `<text x="${sub.width / 2}" y="${lines.length === 1 ? 49 : 34 + idx * 28}" text-anchor="middle" font-family="sans-serif" font-size="${lines.length === 1 ? 21 : 18}" font-weight="600" fill="#ffffff">${escapeXml(l)}</text>`,
      ).join('');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sub.width}" height="${sub.height}">${lines.length ? `<rect x="16" y="4" width="${sub.width - 32}" height="${sub.height - 8}" rx="8" fill="rgba(8,10,14,0.78)"/>${tSpans}` : ''}</svg>`;
      const svgPath = join(tempDir, `sub-${i}.svg`);
      await writeFile(svgPath, svg, 'utf8');
      await runProcess(renderer.bin, ['-o', sub.path, svgPath]);
    }
    return;
  }

  if (renderer.kind === 'pillow') {
    const pyScript = join(tempDir, 'render_overlays.py');
    const specPath = join(tempDir, 'overlay-spec.json');
    await writeFile(specPath, JSON.stringify(spec), 'utf8');
    await writeFile(
      pyScript,
      [
        'import json, sys, os',
        'from PIL import Image, ImageDraw, ImageFont',
        'spec = json.load(open(sys.argv[1]))',
        'font_path = next((p for p in ["/System/Library/Fonts/PingFang.ttc","/System/Library/Fonts/STHeiti Light.ttc","/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"] if os.path.exists(p)), None)',
        'def get_font(sz): return ImageFont.truetype(font_path, sz) if font_path else ImageFont.load_default()',
        'wm = spec.get("watermark")',
        'if wm:',
        '  img = Image.new("RGBA", (wm["width"], wm["height"]), (0,0,0,0))',
        '  d = ImageDraw.Draw(img)',
        '  f = get_font(18)',
        '  for y in range(40, wm["height"], 180):',
        '    for x in range(40, wm["width"], 260):',
        '      d.text((x, y), wm["text"], font=f, fill=(255,255,255,64))',
        '  img.save(wm["path"])',
        'for s in spec.get("subtitles", []):',
        '  img = Image.new("RGBA", (s["width"], s["height"]), (0,0,0,0))',
        '  d = ImageDraw.Draw(img)',
        '  if s["text"].strip():',
        '    d.rounded_rectangle([16,4,s["width"]-16,s["height"]-4], radius=8, fill=(8,10,14,195))',
        '    d.multiline_text((s["width"]//2, s["height"]//2), s["text"], font=get_font(19), fill=(255,255,255,245), anchor="mm", align="center")',
        '  img.save(s["path"])',
      ].join('\n'),
      'utf8',
    );
    await runProcess(renderer.bin, [pyScript, specPath]);
  }
}

function findShotAtMs(shots, ms) {
  for (const shot of shots) {
    if (ms >= shot.startMs && ms < shot.endMs) return shot;
  }
  return shots[shots.length - 1];
}

export function buildAudioFilterGraph(audioInputs, totalDurationMs, audioMix) {
  // audioInputs: Array<{ inputIdx, kind: 'voice'|'bgm'|'segment', startMs?, durationMs?, sourceOffsetMs?, volume? }>
  if (audioInputs.length === 0) return null;
  const totalSec = (totalDurationMs / 1000).toFixed(3);
  const labels = [];
  const chains = [];

  for (let i = 0; i < audioInputs.length; i += 1) {
    const item = audioInputs[i];
    const outLabel = `a${i}`;
    if (item.kind === 'voice') {
      chains.push(`[${item.inputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${totalSec}[${outLabel}]`);
    } else if (item.kind === 'sfx') {
      const {startMs, durationMs, volume, fadeInMs = 0, fadeOutMs = 0} = item;
      if (![startMs, durationMs, fadeInMs, fadeOutMs].every(v => Number.isSafeInteger(v) && v >= 0) ||
          !durationMs || startMs + durationMs > totalDurationMs || fadeInMs + fadeOutMs > durationMs ||
          !Number.isFinite(volume) || volume < 0 || volume > 1) throw Error('Invalid sound effect timing or volume');
      const fadeIn = fadeInMs ? ',afade=t=in:d=' + fadeInMs / 1000 : '';
      const fadeOut = fadeOutMs ? ',afade=t=out:st=' + (durationMs - fadeOutMs) / 1000 + ':d=' + fadeOutMs / 1000 : '';
      chains.push(`[${item.inputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,atrim=duration=${durationMs / 1000},volume=${volume}${fadeIn}${fadeOut},adelay=${startMs}:all=1,apad,atrim=0:${totalSec}[${outLabel}]`);
    } else if (item.kind === 'bgm') {
      const vol = Math.max(0, Math.min(1, (audioMix.bgmVolume ?? 35) / 100)).toFixed(2);
      const fadeIn = audioMix.bgmFadeInMs > 0 ? `,afade=t=in:st=0:d=${(audioMix.bgmFadeInMs / 1000).toFixed(3)}` : '';
      const fadeOutStart = Math.max(0, (totalDurationMs - (audioMix.bgmFadeOutMs ?? 0)) / 1000).toFixed(3);
      const fadeOut = audioMix.bgmFadeOutMs > 0 ? `,afade=t=out:st=${fadeOutStart}:d=${(audioMix.bgmFadeOutMs / 1000).toFixed(3)}` : '';
      chains.push(`[${item.inputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${vol}${fadeIn}${fadeOut},apad,atrim=0:${totalSec}[${outLabel}]`);
    } else {
      const offsetSec = ((item.sourceOffsetMs ?? 0) / 1000).toFixed(3);
      const durSec = ((item.durationMs ?? 1000) / 1000).toFixed(3);
      const delayMs = Math.max(0, Math.round(item.startMs ?? 0));
      const vol = Math.max(0, Math.min(1, (item.volume ?? 100) / 100)).toFixed(2);
      chains.push(
        `[${item.inputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=start=${offsetSec}:duration=${durSec},asetpts=PTS-STARTPTS,volume=${vol},adelay=${delayMs}|${delayMs},apad,atrim=0:${totalSec}[${outLabel}]`,
      );
    }
    labels.push(`[${outLabel}]`);
  }

  if (labels.length === 1) {
    return {
      filterComplex: chains[0].replace(`[a0]`, '[aout]'),
      mapAudio: '[aout]',
    };
  }
  chains.push(`${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0,atrim=0:${totalSec}[aout]`);
  return {
    filterComplex: chains.join(';'),
    mapAudio: '[aout]',
  };
}

// ============================================================================
// Core Render Entrypoint
// ============================================================================

export async function renderReviewMp4FromPack({
  packPath,
  outputPath,
  watermark = DEFAULT_WATERMARK,
  subtitles = true,
  fps = 15,
  ffmpegPath: rawFfmpeg,
  ffprobePath: rawFfprobe,
  forceOverlay = false,
  forceNoUnicodeRenderer = false,
  dryRun = false,
}) {
  const ffmpeg = resolveBinaryPath(rawFfmpeg || process.env.FFMPEG_PATH || 'ffmpeg', [
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
  ]);
  const ffprobe = resolveBinaryPath(rawFfprobe || process.env.FFPROBE_PATH || 'ffprobe', [
    '/opt/homebrew/bin/ffprobe',
    '/usr/local/bin/ffprobe',
  ]);

  const zipBytes = await readFile(resolve(packPath));
  const entries = readZipEntries(zipBytes);
  const manifestRaw = entries.get('render-manifest.json');
  if (!manifestRaw) {
    throw new Error('render-manifest.json not found inside video-pack.zip.');
  }
  const manifest = JSON.parse(manifestRaw.toString('utf8'));
  const srtRaw = entries.get('subtitles.srt');
  const srtText = srtRaw ? srtRaw.toString('utf8') : '';

  const plan = planReviewTimeline(manifest, srtText, { watermark, subtitles, fps });
  const capabilities = dryRun
    ? { hasDrawtext: !forceOverlay, hasOverlay: true, hasSubtitles: false }
    : await detectFfmpegCapabilities(ffmpeg);
  const overlayMode = forceOverlay || !capabilities.hasDrawtext ? 'png_overlay' : 'drawtext';
  const unicodeRenderer = detectUnicodeTextRenderer({ forceNoUnicodeRenderer });
  const cjkFontFile = overlayMode === 'drawtext' ? findCjkFontFile() : null;
  const hasAnyNonAscii = hasNonAscii(plan.watermarkText) || plan.cues.some((c) => hasNonAscii(c.text));
  const warnings = [];
  let nonAsciiDropped = false;

  if (overlayMode === 'png_overlay' && hasAnyNonAscii && !unicodeRenderer) {
    nonAsciiDropped = true;
    warnings.push(
      'Host has no Unicode/CJK vector renderer (swift/rsvg-convert/Pillow); non-ASCII characters were stripped in 5x7 ASCII PNG fallback.',
    );
  }
  if (overlayMode === 'drawtext' && hasAnyNonAscii && !cjkFontFile) {
    warnings.push(
      'No CJK font file detected for ffmpeg drawtext; non-ASCII characters may render as missing glyphs.',
    );
  }

  if (dryRun) {
    return {
      dryRun: true,
      packPath: resolve(packPath),
      outputPath: resolve(outputPath),
      overlayMode,
      unicodeRenderer: unicodeRenderer?.kind ?? null,
      nonAsciiDropped,
      warnings,
      capabilities,
      plan: {
        workId: plan.workId,
        sourceRevision: plan.sourceRevision,
        aspectRatio: plan.aspectRatio,
        size: plan.size,
        totalDurationMs: plan.totalDurationMs,
        fps: plan.fps,
        shotCount: plan.shots.length,
        cueCount: plan.cues.length,
        hasVoice: Boolean(plan.audioMix.voicePath || plan.audioMix.voiceSegments.length > 0),
        hasBgm: Boolean(plan.audioMix.bgmPath),
      },
    };
  }

  return withSingleFfmpeg(async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'makucut-review-mp4-'));
    try {
      const { width, height } = plan.size;
      const shotNormPaths = [];

      // 1. Normalize every shot sequentially (single-active ffmpeg)
      for (const shot of plan.shots) {
        const rawEntry = shot.artifactPath ? entries.get(shot.artifactPath) : null;
        let sourcePath;
        let isVideo = shot.mediaType === 'video';
        if (rawEntry) {
          const ext = extname(shot.artifactPath) || '.png';
          sourcePath = join(tempDir, `shot-src-${shot.index}${ext}`);
          await writeFile(sourcePath, rawEntry);
        } else {
          sourcePath = join(tempDir, `shot-placeholder-${shot.index}.png`);
          await writeFile(
            sourcePath,
            renderPlaceholderFramePng(width, height, `SHOT #${String(shot.index).padStart(2, '0')} PENDING`),
          );
          isVideo = false;
        }

        const durSec = (shot.durationMs / 1000).toFixed(3);
        const tail = !isVideo && shot.endFramePath;
        const extra = [];
        if (tail) {
          const bytes = entries.get(tail);
          if (!bytes) throw Error('Missing selected end frame for ' + shot.shotId);
          const file = join(tempDir, 'end-' + shot.index + extname(tail));
          await writeFile(file, bytes);
          extra.push('-loop', '1', '-i', file);
        }
        const normPath = join(tempDir, `shot-norm-${shot.index}.mp4`);
        const scalePad = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${plan.fps},format=yuv420p`;
        const vf = isVideo
          ? `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${plan.fps},tpad=stop_mode=clone:stop_duration=${durSec},format=yuv420p`
          : scalePad;

        await runProcess(ffmpeg, [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          ...(isVideo ? [] : ['-loop', '1']),
          '-i',
          sourcePath,
          ...extra,
          '-t',
          durSec,
          ...(tail ? ['-filter_complex',
            `[0:v]${scalePad},setsar=1,settb=AVTB[a];[1:v]${scalePad},setsar=1,settb=AVTB[b];` +
            `[a][b]xfade=transition=fade:duration=${Math.min(1.2, shot.durationMs * .00015)}:offset=${shot.durationMs / 1500 - Math.min(.6, shot.durationMs * .000075)}`
          ] : ['-vf', vf]),
          '-an',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-pix_fmt',
          'yuv420p',
          normPath,
        ]);
        shotNormPaths.push(normPath);
      }

      const shotsListPath = join(tempDir, 'shots.txt');
      await writeFile(
        shotsListPath,
        `${shotNormPaths.map((p) => `file '${escapeConcatPath(p)}'`).join('\n')}\n`,
        'utf8',
      );

      // 2. Prepare overlay assets (use Unicode vector renderer when available for CJK/bilingual text)
      const watermarkPath = join(tempDir, 'watermark.png');
      const useUnicodeRenderer = Boolean(unicodeRenderer && (hasAnyNonAscii || overlayMode === 'png_overlay'));
      const subtitleCuePaths = new Map();
      if (useUnicodeRenderer) {
        const subSpecs = [];
        if (overlayMode === 'png_overlay') {
          for (const cue of plan.cues) {
            const cuePath = join(tempDir, `sub-${cue.index}.png`);
            subtitleCuePaths.set(cue.index, cuePath);
            subSpecs.push({ path: cuePath, text: cue.text, width, height: SUBTITLE_STRIP_HEIGHT });
          }
        }
        await renderUnicodeOverlaysBatch(unicodeRenderer, tempDir, {
          watermark: { path: watermarkPath, text: plan.watermarkText, width, height, badgeY: 64 },
          subtitles: subSpecs,
        });
      } else {
        await writeFile(watermarkPath, renderWatermarkPng(width, height, plan.watermarkText));
      }

      const inputs = [
        '-f', 'concat', '-safe', '0', '-i', shotsListPath,
        '-i', watermarkPath,
      ];
      const filterParts = [];
      let videoLabel = '[0:v]';

      if (overlayMode === 'png_overlay') {
        // Real-time top HUD concat strip (10fps <= 600 frames, else 5fps)
        const hudFps = plan.totalDurationMs <= 60_000 ? 10 : 5;
        const stepMs = Math.round(1000 / hudFps);
        const hudLines = [];
        let frameIdx = 0;
        for (let t = 0; t < plan.totalDurationMs; t += stepMs) {
          const shot = findShotAtMs(plan.shots, t);
          const shotLabel = `SHOT #${String(shot.index).padStart(2, '0')}/${String(plan.shots.length).padStart(2, '0')} ${shot.shotId}`;
          const hudPath = join(tempDir, `hud-${frameIdx}.png`);
          await writeFile(hudPath, renderTopHudPng(width, shotLabel, formatTimecode(t)));
          const dur = Math.min(stepMs, plan.totalDurationMs - t) / 1000;
          hudLines.push(`file '${escapeConcatPath(hudPath)}'`);
          hudLines.push(`duration ${dur.toFixed(3)}`);
          frameIdx += 1;
        }
        hudLines.push(`file '${escapeConcatPath(join(tempDir, `hud-${Math.max(0, frameIdx - 1)}.png`))}'`);
        const hudConcatPath = join(tempDir, 'hud.txt');
        await writeFile(hudConcatPath, `${hudLines.join('\n')}\n`, 'utf8');
        const hudInputIdx = 2;
        inputs.push('-f', 'concat', '-safe', '0', '-i', hudConcatPath);

        filterParts.push(`${videoLabel}[1:v]overlay=0:0[vwm]`);
        filterParts.push(`[vwm][${hudInputIdx}:v]overlay=0:0:shortest=1[vhud]`);
        videoLabel = '[vhud]';

        // Optional bottom subtitle strip concat
        if (plan.cues.length > 0) {
          const blankSubPath = join(tempDir, 'sub-blank.png');
          await writeFile(blankSubPath, renderSubtitleStripPng(width, '', 0));
          const subLines = [];
          let cursorMs = 0;
          let lastSubPath = blankSubPath;
          for (const cue of plan.cues) {
            const start = Math.max(cursorMs, cue.startMs);
            const end = Math.min(plan.totalDurationMs, cue.endMs);
            if (start > cursorMs) {
              subLines.push(`file '${escapeConcatPath(blankSubPath)}'`);
              subLines.push(`duration ${((start - cursorMs) / 1000).toFixed(3)}`);
            }
            if (end > start) {
              const cuePath = subtitleCuePaths.get(cue.index) ?? join(tempDir, `sub-${cue.index}.png`);
              if (!subtitleCuePaths.has(cue.index)) {
                await writeFile(cuePath, renderSubtitleStripPng(width, cue.text, cue.index));
              }
              subLines.push(`file '${escapeConcatPath(cuePath)}'`);
              subLines.push(`duration ${((end - start) / 1000).toFixed(3)}`);
              lastSubPath = cuePath;
              cursorMs = end;
            }
          }
          if (cursorMs < plan.totalDurationMs) {
            subLines.push(`file '${escapeConcatPath(blankSubPath)}'`);
            subLines.push(`duration ${((plan.totalDurationMs - cursorMs) / 1000).toFixed(3)}`);
            lastSubPath = blankSubPath;
          }
          subLines.push(`file '${escapeConcatPath(lastSubPath)}'`);
          const subConcatPath = join(tempDir, 'sub.txt');
          await writeFile(subConcatPath, `${subLines.join('\n')}\n`, 'utf8');
          const subInputIdx = 3;
          inputs.push('-f', 'concat', '-safe', '0', '-i', subConcatPath);
          filterParts.push(`${videoLabel}[${subInputIdx}:v]overlay=0:${height - SUBTITLE_STRIP_HEIGHT}:shortest=1[vsub]`);
          videoLabel = '[vsub]';
        }
      } else {
        // drawtext mode when ffmpeg has libfreetype/drawtext
        filterParts.push(`${videoLabel}[1:v]overlay=0:0[vwm]`);
        const fontOpt = cjkFontFile ? `:fontfile='${escapeDrawtext(cjkFontFile)}'` : '';
        const drawParts = [];
        for (const shot of plan.shots) {
          const s = (shot.startMs / 1000).toFixed(3);
          const e = (shot.endMs / 1000).toFixed(3);
          const lbl = escapeDrawtext(`SHOT #${String(shot.index).padStart(2, '0')}/${String(plan.shots.length).padStart(2, '0')} ${shot.shotId}`);
          drawParts.push(
            `drawtext=text='${lbl}'${fontOpt}:x=16:y=16:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=8:enable='between(t,${s},${e})'`,
          );
        }
        drawParts.push(
          `drawtext=text='TC %{pts\\:hms}'${fontOpt}:x=w-tw-16:y=16:fontsize=22:fontcolor=yellow:box=1:boxcolor=black@0.65:boxborderw=8`,
        );
        for (const cue of plan.cues) {
          const s = (cue.startMs / 1000).toFixed(3);
          const e = (cue.endMs / 1000).toFixed(3);
          drawParts.push(
            `drawtext=text='${escapeDrawtext(cue.text)}'${fontOpt}:x=(w-tw)/2:y=h-84:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=8:enable='between(t,${s},${e})'`,
          );
        }
        filterParts.push(`[vwm]${drawParts.join(',')}[vdraw]`);
        videoLabel = '[vdraw]';
      }

      // 3. Prepare audio inputs
      const audioInputs = [];
      let nextInputIdx = inputs.filter((x) => x === '-i').length;

      const writeAudioEntry = async (relPath, tag) => {
        const data = relPath ? entries.get(relPath) : null;
        if (!data) return null;
        const p = join(tempDir, `${tag}${extname(relPath) || '.wav'}`);
        await writeFile(p, data);
        return p;
      };

      const voiceFile = await writeAudioEntry(plan.audioMix.voicePath, 'voice');
      if (voiceFile) {
        if (plan.audioMix.voiceOffsetMs > 0) inputs.push('-ss', String(plan.audioMix.voiceOffsetMs / 1000));
        inputs.push('-i', voiceFile);
        audioInputs.push({ inputIdx: nextInputIdx, kind: 'voice' });
        nextInputIdx += 1;
      }

      for (let i = 0; i < plan.audioMix.voiceSegments.length; i += 1) {
        const seg = plan.audioMix.voiceSegments[i];
        const segFile = await writeAudioEntry(seg.path, `seg-${i}`);
        if (!segFile) continue;
        inputs.push('-i', segFile);
        audioInputs.push({
          inputIdx: nextInputIdx,
          kind: 'segment',
          startMs: seg.startMs,
          durationMs: seg.durationMs,
          sourceOffsetMs: seg.sourceOffsetMs ?? 0,
          volume: seg.volume ?? 100,
        });
        nextInputIdx += 1;
      }

      const bgmFile = await writeAudioEntry(plan.audioMix.bgmPath, 'bgm');
      if (bgmFile) {
        inputs.push('-stream_loop', '-1', '-i', bgmFile);
        audioInputs.push({ inputIdx: nextInputIdx, kind: 'bgm' });
        nextInputIdx += 1;
      }

      for (const cue of plan.audioMix.soundEffects) {
        const effect = await writeAudioEntry(cue.path, 'sfx_' + nextInputIdx);
        if (!effect) throw Error('Missing sound effect file in video pack');
        if (cue.loop) inputs.push('-stream_loop', '-1');
        inputs.push('-i', effect);
        audioInputs.push({ ...cue, inputIdx: nextInputIdx++, kind: 'sfx' });
      }
      const audioGraph = buildAudioFilterGraph(audioInputs, plan.totalDurationMs, plan.audioMix);
      if (audioGraph) {
        filterParts.push(audioGraph.filterComplex);
      }

      const finalOut = resolve(outputPath);
      const totalSec = (plan.totalDurationMs / 1000).toFixed(3);
      const finalArgs = [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        ...inputs,
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        videoLabel,
        ...(audioGraph ? ['-map', audioGraph.mapAudio] : []),
        '-t',
        totalSec,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        ...(audioGraph ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100'] : []),
        finalOut,
      ];

      await runProcess(ffmpeg, finalArgs);

      let probe = null;
      try {
        const { stdout } = await runProcess(ffprobe, [
          '-v',
          'error',
          '-show_entries',
          'format=duration,size:stream=codec_type,codec_name,width,height',
          '-of',
          'json',
          finalOut,
        ]);
        probe = JSON.parse(stdout);
      } catch {
        probe = null;
      }

      return {
        dryRun: false,
        outputPath: finalOut,
        byteSize: (await stat(finalOut)).size,
        overlayMode,
        unicodeRenderer: useUnicodeRenderer ? unicodeRenderer.kind : null,
        nonAsciiDropped,
        warnings,
        capabilities,
        workId: plan.workId,
        sourceRevision: plan.sourceRevision,
        aspectRatio: plan.aspectRatio,
        size: plan.size,
        durationMs: plan.totalDurationMs,
        shotCount: plan.shots.length,
        cueCount: plan.cues.length,
        hasAudio: Boolean(audioGraph),
        probe,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });
}

// Standalone CLI execution when invoked directly
async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      'Usage: node makucut-review-mp4.mjs --pack <video-pack.zip> --out <review.mp4> [--watermark <text>] [--no-subtitles] [--fps <n>] [--force-overlay] [--dry-run]',
    );
    return;
  }
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--dry-run') { opts.dryRun = true; continue; }
    if (k === '--force-overlay') { opts.forceOverlay = true; continue; }
    if (k === '--no-subtitles') { opts.subtitles = false; continue; }
    const v = argv[i + 1];
    if (!v || v.startsWith('--')) throw new Error(`Missing value for ${k}`);
    i += 1;
    if (k === '--pack') opts.packPath = v;
    else if (k === '--out') opts.outputPath = v;
    else if (k === '--watermark') opts.watermark = v;
    else if (k === '--fps') opts.fps = Number(v);
    else if (k === '--ffmpeg') opts.ffmpegPath = v;
    else if (k === '--ffprobe') opts.ffprobePath = v;
    else throw new Error(`Unknown option: ${k}`);
  }
  if (!opts.packPath) throw new Error('--pack <video-pack.zip> is required');
  if (!opts.outputPath) opts.outputPath = `${basename(opts.packPath, '.zip')}-review.mp4`;
  const result = await renderReviewMp4FromPack(opts);
  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
