#!/usr/bin/env node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { renderReviewMp4FromPack } from './makucut-review-mp4.mjs';
import { runSrt } from './makucut-srt.mjs';
import { applyPreset, checkPreset } from './makucut-presets.mjs';
import { compareCard } from './makucut-compare.mjs';
import { commandHelp } from './makucut-help.mjs';
import process from 'node:process';
import { createMakucutClient, DEFAULT_BASE_URL, MakucutApiError } from './makucut-client.mjs';
import { TRANSFER_COMMANDS, runTransfer } from './makucut-transfer.mjs';
import { WORKFLOW_COMMANDS } from './makucut-workflows.mjs';
import { successOutput, failureOutput, transferMismatchOutput } from './makucut-output.mjs';
import { loadCreatorConfig, saveCreatorConfig } from './makucut-config.mjs';

const USAGE = `Makucut Creator CLI (zero-dependency Node ESM)

Connection:
  connection-status [--config <path>]                 Check the saved connection without changing it
  connect --base-url <url>                             Save connection and prompt for a delegation token
  connect --base-url <url> --token-stdin               Read the token from stdin (for scripted setup)
  connect --base-url <url> --config <path>             Use a private config file outside the default path

Environment:
  MAKUCUT_BASE_URL    Legacy fallback; the saved connection takes precedence
  MAKUCUT_TOKEN       Legacy fallback delegation token (mc_dlg_...) — never printed
  MAKUCUT_BASIC_AUTH  Legacy fallback Basic Auth credentials (user:pass) for gated gateways

Usage:
  node "\${SKILL_DIR}/scripts/makucut.mjs" <command> [options]
  node "\${SKILL_DIR}/scripts/makucut.mjs" <command> --help   Offline help, no connection required

Discovery & Account:
  manifest                                             GET /api/v1/agent/manifest
  whoami                                               GET /api/v1/me
  membership                                           GET /api/v1/membership/me
  presets                                              GET /api/v1/presets
  compare-srt --work-id <id> --file <input.srt>
  preflight-srt --work-id <id> --file <input.srt>
  save-srt --work-id <id> --file <input.srt> --revision <n> --digest <sha256> --save-draft
  export-srt --work-id <id> --out <new.srt>
  list-presets                                         GET /api/v1/me/presets
  create-preset --json-file <preset> --idempotency-key <key>
  update-preset --preset-id <id> --revision <preset-rev> --json-file <preset> --idempotency-key <key>
  apply-preset --library personal|system --preset-id <id> --version <effect-version> --work-id <id> --revision <work-rev> [--field <dimension> | --shot-id <id>] [--replace-manual] [--confirm --idempotency-key <key> [--change-digest <digest>]]
  compare-card --work-id <id> --card-id <id> --version <n> --scope work|unit|shot [--unit-id <id>] [--shot-id <id>]
  mv-presets [--locale zh-CN|en] [--pipeline-id mv_song_v1|visual_led_v1]
  export-table --work-id <id> --scope outline|units|shots
  complete-shots --work-id <id> [--unit-id <id>] --json-file <request-or-empty-table-rows>
  estimate-shots --work-id <id> --unit-id <id> --json-file <estimate-request>
  preflight-table --work-id <id> --json-file <document>
  apply-table --work-id <id> --json-file <confirmed-request> --idempotency-key <key>
  list-works                                           GET /api/v1/works
  get-work --work-id <id>                              GET /api/v1/works/:workId
  state --work-id <id>                                 Inspect playback blockers and next action
  preview-manifest --work-id <id>                      Read the authorized preview manifest
  prepare-frames --work-id <id> [--revision <n>] [--unit-id <id>] [--shot-id <id>] [--frame start|end|both] [--route-id <id>] --out <new-dir>
  check-frames --pack <dir> [--profile <local.json> [--execute]]
  reference-prompts --work-id <id> [--stage <stage>] [--unit-id <id>] [--shot-id <id>]  GET /api/v1/works/:workId/reference-prompts
  quote --json '{...}'                                 POST /api/v1/billing/quote
  asr-quota                                            GET /api/v1/billing/asr-quota
  payments-catalog                                     GET /api/v1/payments/catalog
  create-checkout --sku <id> [--return-url /me] [--origin <url>]  POST /api/v1/payments/checkout

Mode A — Direct Upload & Editing (0 Credits):
  create-work --json '{"title":"...","genre":"other","directorStyle":"other"}'
  patch-work --work-id <id> --revision <n> --json '{}' [--idempotency-key <key>] PATCH /api/v1/works/:workId
  delete-work --work-id <id>                           DELETE /api/v1/works/:workId
  create-unit --work-id <id> --revision <n> --json '{}'
  patch-unit --work-id <id> --unit-id <id> --revision <n> --json '{}'
  upsert-unit --work-id <id> [--unit-id <id>] --revision <n> --json '{}'
  delete-unit --work-id <id> --unit-id <id> --revision <n>
  reorder-units --work-id <id> --revision <n> --json '{"unitIds":["<id>", "..."]}'
  set-recipe --work-id <id> --unit-id <id> --revision <n> --json '{}'
  create-shot --work-id <id> --unit-id <id> --revision <n> --json '{}'
  patch-shot --work-id <id> --unit-id <id> --shot-id <id> --revision <n> --json '{}'
  upsert-shot --work-id <id> --unit-id <id> [--shot-id <id>] --revision <n> --json '{}'
  delete-shot --work-id <id> --unit-id <id> --shot-id <id> --revision <n>
  reorder-shots --work-id <id> --unit-id <id> --revision <n> --json '{"shotIds":["<id>", "..."]}'
  set-poster --work-id <id> --aspect 9:16|16:9 (--file <image> | --shot-id <id> --frame startFrame|endFrame | --clear upload|shot) [--revision <n>]
  upload-shot --pack <dir> --key <job-key> [--file <image>] [--revision <n>]
  upload-shot --work-id <id> --unit-id <id> --shot-id <id> --file <path> [--slot referenceFrame|endFrame|videoClip] [--revision <n>]
  patch-asset --work-id <id> --asset-id <id> --revision <n> --json '{}' [--save]
  create-asset --work-id <id> --revision <n> --json '{}'
  upload-asset --work-id <id> --asset-id <id> --file <path> [--role <role> | --view <view>] [--kind <kind>] [--revision <n>] [--replace-file-id <id>]
  upload-recording --work-id <id> --type song|instrumental --file <path> --revision <n> --idempotency-key <key>
  list-recordings --work-id <id>
  preview-recording --work-id <id> --candidate-id <id> --file-id <id> --out <new-file>
  adopt-recording --work-id <id> --candidate-id <id> --file-id <id> --revision <n> --idempotency-key <key> --confirm (instrumental clears subtitles)
  upload-audio --work-id <id> --kind voice|bgm --file <path> [--revision <n>]
  download-media --work-id <id> --file <id|name> --out <path>
  export-video-pack --work-id <id> [--revision <n>] [--json '{}'] [--out <video-pack.zip>]
  export-review-mp4 (--pack <video-pack.zip> | --work-id <id>) --out <review.mp4> [--watermark <text>] [--no-subtitles] [--fps <n>] [--dry-run]
  submit-candidate --work-id <id> --revision <n> [--json '{}']
  update-sharing --work-id <id> [--visibility h5_only|public_materials|code_materials] [--allow-download] [--consent-confirmed] [--access-code <code>] [--json '{}']

Draft transfer (0 credits):
  export-work --work-id <id> --out <dir>
  import-work --bundle <dir>
  verify-work --bundle <dir> --work-id <target id>
  transfer-work --work-id <source id> --out <dir>
  --source-base-url <url> / --target-base-url <url>
  --source-config <path> / --target-config <path>
  MAKUCUT_SOURCE_TOKEN / MAKUCUT_TARGET_TOKEN  Delegation tokens for each site
  MAKUCUT_SOURCE_BASIC_AUTH / MAKUCUT_TARGET_BASIC_AUTH  Optional outer gateway credentials

MV (mv_song_v1):
    Upload the song with upload-audio --kind voice. Save lyrics in audioMaster.subtitles.scriptText
    and timed cues in milliseconds, then patch-work with mvOutline (kind="mv", conceptSummary,
    visualMotifs) or use export-table / preflight-table / apply-table (--scope outline|units|shots).
    Keep each shot <= 10000ms (10s) unless an adopted MV master allows longer still/static preview.
    Check state before upsert-unit. If storyboardReviewRequired is true, review shots and clear via
    patch-work with clearStaleStages:["storyboard"]. Outline text alone cannot unlock units.
    For framePrompts set motionType=static or motionType=action with action and an endFrame prompt.
    Upload first and last images separately with --slot referenceFrame and --slot endFrame.
    generate-music defaults to BGM. Only after quote and approval, use --execution-mode platform
    with --json '{"kind":"song","musicStylePrompt":"Indie rock","confirmPlatform":true}' for a new song.
    Raw generate-audio kind=song also requires confirmPlatform=true in JSON after cost approval.
    Reuse saved lyrics and poll the original job. Never retry an uncertain submission.

Creation workflows:
  generate-outline --work-id <id> --json '{"instruction":"..."}'
  build-assets --work-id <id> --json '{"assets":[{"kind":"character","name":"..."}]}'
  generate-music --work-id <id> --json '{"prompt":"..."}' [--file <path>]
  split-shots --work-id <id> [--unit-id <id>] [--json '{}']
  render-shot-frames --work-id <id> [--unit-id <id>] [--json '{}']
  deliver-work --work-id <id> [--json '{"submitCandidate":false}']
    The workflow client also handles generate-ideas and generate-subtitles.
  --execution-mode auto|local-worker|platform (default auto)
  --creative-engine-mode basic|platform_engine (basic available)
  --local-result-file <path>  JSON from your own model for a basic text step

Platform generation & job commands:
  generate-ideas --json '{"prompt":"...","genre":"other"}'
  refine-outline --work-id <id> --revision <n> --json '{"instruction":"..."}'
  split-units --work-id <id> --revision <n> [--json '{"targetUnitCount":4}']
  generate-subtitles --work-id <id> --revision <n> --json '{"source":"outline|script|voice|video","language":"zh"}'
    For source=video, include "video":{"unitId":"uni_...","shotId":"sht_..."} in the request JSON.
  generate-assets --work-id <id> --revision <n> [--json '{"scope":"missing"}']
  generate-shots --work-id <id> --unit-id <id> --revision <n> --json '{"mode":"storyboard_only|frames_only","scope":"missing"}'
    Platform mode: run storyboard_only first, then frames_only. storyboard_and_frames is BYOK-only.
  generate-audio --work-id <id> --revision <n> --json '{"kind":"voice|bgm|song","prompt":"..."}'
    Timed voice JSON: {"kind":"voice","includeSubtitles":true,"scriptText":"..."}
  get-job --job-id <id> [--work-id <required for wjb_>]
  wait-job --job-id <id> [--work-id <required for wjb_>] [--interval-ms <ms>] [--timeout-ms <ms>]

Payload & Output options:
  --config <path>       Override the private connection file (default: ~/.config/makucut/creator.env)
  --json '<json>'       Inline JSON object payload
  --json-file <path>    Read JSON object payload from a file
  --output json         Print a single machine-readable success or failure envelope
  --quiet               Print compact summary (id / revision / status) instead of full work payload
  --select <dot.path>   Extract a single nested field (e.g. --select work.revision)
`;

// Only two-space command rows are invocations. Keep overview and detail syntax in sync.
const commands = new Map();
for (const [line, name] of USAGE.matchAll(/^  ([a-z][a-z0-9-]+)\b.*$/gm)) {
  if (name === 'node') continue;
  if (!commands.has(name)) commands.set(name, []);
  commands.get(name).push(line);
}

/**
 * Parses CLI flags into `{ flags, positionals, unitIdCount }`.
 * @param {string[]} argv
 */
function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const flags = {};
  /** @type {string[]} */
  const positionals = [];
  let unitIdCount = 0;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      if (arg === '--unit-id' || arg.startsWith('--unit-id=')) unitIdCount++;
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg === '-h') {
      flags.help = true;
    } else {
      positionals.push(arg);
    }
  }

  return { flags, positionals, unitIdCount };
}

/**
 * @param {Record<string, string | boolean>} flags
 * @param {string} name
 * @param {string} [fallback]
 */
function requireFlag(flags, name, fallback) {
  const val = flags[name] ?? fallback;
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`Missing required option: --${name}`);
  }
  return val.trim();
}

/**
 * @param {Record<string, string | boolean>} flags
 * @param {boolean} required
 */
function parseRevision(flags, required = false) {
  const raw = flags.revision;
  if (raw === true) throw new Error('Missing required option value: --revision <positive integer>');
  if (raw === undefined || raw === false) {
    if (required) throw new Error('Missing required option: --revision <positive integer>');
    return undefined;
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`Invalid --revision value: ${String(raw)}`);
  }
  return num;
}

/** @param {string} raw */
function parseTableJson(raw) {
  // Check decoded names per object before JSON.parse can discard an earlier value.
  const objects = [];
  for (const [token] of raw.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (token.endsWith(':')) {
      const keys = objects.at(-1);
      const key = JSON.parse(token.slice(0, -1));
      if (keys?.has(key)) throw new Error('Duplicate JSON key in table input. Keep one value per key.');
      keys?.add(key);
    }
  }
  return JSON.parse(raw);
}

/**
 * @param {Record<string, string | boolean>} flags
 * @param {boolean} required
 * @param {(raw: string) => any} parse
 */
async function readJsonPayload(flags, required = false, parse = JSON.parse) {
  if (typeof flags['json-file'] === 'string') {
    const raw = await readFile(flags['json-file'], 'utf8');
    return parse(raw);
  }
  if (typeof flags.json === 'string') {
    return parse(flags.json);
  }
  if (required) {
    throw new Error('Missing JSON payload: pass --json \'{...}\' or --json-file <path>');
  }
  return {};
}

/**
 * Parses a boolean CLI flag (`--flag`, `--flag=true`, `--flag=false`).
 * @param {string | boolean | undefined} raw
 * @returns {boolean | undefined}
 */
function parseOptionalBool(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw === 'boolean') return raw;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  throw new Error(`Invalid boolean flag value: ${raw}`);
}

/**
 * Extracts a dot-separated path (e.g. `work.revision`) from an object.
 * @param {unknown} obj
 * @param {string} pathExpr
 */
function selectPath(obj, pathExpr) {
  const parts = pathExpr.split('.').filter(Boolean);
  /** @type {any} */
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined;
    }
    cur = cur[part];
  }
  return cur;
}

/**
 * Builds a concise context-friendly summary for `--quiet`.
 * @param {unknown} result
 */
function summarizeResult(result) {
  if (!result || typeof result !== 'object') return result;
  /** @type {Record<string, any>} */
  const r = result;
  if (r.work && typeof r.work === 'object') {
    return {
      workId: r.work.id,
      revision: r.work.revision,
      status: r.work.status,
      units: Array.isArray(r.work.units) ? r.work.units.length : undefined,
      assets: Array.isArray(r.work.assets) ? r.work.assets.length : undefined,
    };
  }
  if (r.job && typeof r.job === 'object') {
    return {
      jobId: r.job.id,
      status: r.job.status,
      ...(r.replayed !== undefined ? { replayed: r.replayed } : {}),
    };
  }
  if (r.release && typeof r.release === 'object') {
    return {
      releaseId: r.release.releaseId,
      previewUrl: r.release.previewUrl,
      deduplicated: r.deduplicated,
    };
  }
  if (r.sharing && typeof r.sharing === 'object') {
    return {
      shareId: r.sharing.shareId,
      visibility: r.sharing.visibility,
      playUrl: r.sharing.playUrl,
      materialsUrl: r.sharing.materialsUrl,
    };
  }
  if (r.orderId && r.checkoutUrl) {
    return { orderId: r.orderId, checkoutUrl: r.checkoutUrl };
  }
  return r;
}

function normalizeBaseUrl(raw) {
  try {
    const parsed = new URL(String(raw || '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('invalid protocol');
    return parsed.origin;
  } catch {
    throw new Error('Pass a valid --base-url, for example --base-url https://makucut.com.');
  }
}

async function readTokenFromStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8').trim();
}

async function promptHiddenToken(output = process.stdout) {
  if (!process.stdin.isTTY) {
    throw new Error('Run connect in an interactive terminal, or pass --token-stdin.');
  }

  return new Promise((resolve, reject) => {
    let token = '';
    let finished = false;
    const onData = (chunk) => {
      for (const char of String(chunk)) {
        if (char === '\r' || char === '\n') {
          finish();
          return;
        }
        if (char === '\u0003') {
          cleanup();
          reject(new Error('Connection cancelled.'));
          return;
        }
        if (char === '\u007f') {
          token = token.slice(0, -1);
          continue;
        }
        token += char;
      }
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      cleanup();
      output.write('\n');
      resolve(token.trim());
    };
    const cleanup = () => {
      process.stdin.removeListener('data', onData);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdin.pause();
    };

    output.write('Paste your Makucut delegation token (input is hidden): ');
    process.stdin.resume();
    process.stdin.setRawMode(true);
    process.stdin.on('data', onData);
  });
}

async function connectionStatus(flags) {
  const hints = {
    connected: 'No recovery needed.',
    missing_config: 'Check the saved site and use connect privately in your terminal.',
    unreachable: 'Check the site origin and network before checking again.',
    gateway_blocked: 'Verify gateway access privately with the site operator.',
    unknown: 'Check the site and delegation in Studio. Reconnect privately or reissue if necessary.',
  };
  let origin = null;
  let hasToken = false;
  const report = status => ({ status, hasToken, origin, recovery: hints[status] });
  let config;
  try {
    config = await loadCreatorConfig(typeof flags.config === 'string' ? { configPath: flags.config } : {});
    hasToken = Boolean(config.token);
    origin = normalizeBaseUrl(config.baseUrl);
  } catch {
    return report('missing_config');
  }
  if (!hasToken) return report('missing_config');

  // Reuse the normal authentication headers. Never echo a body, challenge, or transport error.
  let gateway = false;
  const client = createMakucutClient({
    ...config, baseUrl: origin,
    fetchImpl: async (url, init) => {
      const response = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      gateway = response.status === 401 && /^Basic(?:\s|$)/i.test(response.headers.get('www-authenticate') ?? '');
      return response;
    },
  });
  try {
    const me = await client.whoami();
    return report(me?.authenticated === true && typeof me.user?.id === 'string' && me.user.id.trim()
      ? 'connected' : 'unknown');
  } catch (error) {
    if (gateway) return report('gateway_blocked');
    return report(error?.name === 'MakucutTransportError' ? 'unreachable' : 'unknown');
  }
}

async function connectCommand(flags) {
  const configured = await loadCreatorConfig({
    ...(typeof flags.config === 'string' ? { configPath: flags.config } : {}),
  });
  const baseUrl = normalizeBaseUrl(
    (typeof flags['base-url'] === 'string' && flags['base-url']) ||
    configured.baseUrl ||
    DEFAULT_BASE_URL,
  );
  const token = flags['token-stdin'] === true
    ? await readTokenFromStdin()
    : await promptHiddenToken(flags.output === 'json' ? process.stderr : process.stdout);
  if (!token.startsWith('mc_dlg_') || token.length <= 20) {
    throw new Error('Paste a valid delegation token starting with mc_dlg_.');
  }

  const basicAuth = typeof flags['basic-auth'] === 'string'
    ? flags['basic-auth'].trim()
    : configured.basicAuth;
  const client = createMakucutClient({ baseUrl, token, basicAuth });
  await client.whoami();
  const configPath = await saveCreatorConfig({
    MAKUCUT_BASE_URL: baseUrl,
    MAKUCUT_TOKEN: token,
  }, {
    ...(typeof flags.config === 'string' ? { configPath: flags.config } : {}),
  });
  return { ok: true, connected: true, baseUrl, configPath };
}

const [command, ...rest] = process.argv.slice(2);
const { flags, positionals, unitIdCount } = parseArgs(rest);
const machineOutput = flags.output === 'json';
let songSubmission = false;
function writeJson(value) {
  // A fresh invocation creates a new idempotency key. Do not advise replaying a paid song.
  if (songSubmission && value.error && !value.needsReconcile) value.error.retryPolicy = 'none';
  process.stdout.write(JSON.stringify(value) + '\n');
}

async function main() {

  const overview = !command || command === '--help' || command === '-h';
  const name = overview ? undefined : command === 'help' ? positionals[0] : command;
  const wantsHelp = overview || command === 'help' || Object.hasOwn(flags, 'help') || rest.includes('-h');
  if (wantsHelp || !commands.has(command)) {
    const data = name ? commandHelp(name, commands.get(name)) : USAGE;
    if (!data) {
      const message = '本版不支持该命令。请用 --help 查看可用命令，核对拼写和客户端版本。';
      if (machineOutput) {
        const output = failureOutput('help', new Error());
        writeJson({ ...output, error: { ...output.error, code: 'UNKNOWN_COMMAND', message } });
      } else process.stderr.write(message + '\n');
      process.exitCode = 1;
      return;
    }
    if (machineOutput) writeJson({ ok: true, command: 'help', data });
    else process.stdout.write(data);
    return;
  }
  if (flags.output !== undefined && !machineOutput) throw new Error('Use --output json.');

  let result;

  if (command === 'connect' || command === 'connection-status') {
    result = command === 'connect' ? await connectCommand(flags) : await connectionStatus(flags);
    if (machineOutput) {
      const output = successOutput(command, result, result, flags);
      writeJson(command === 'connection-status'
        ? { ...output, connected: result.status === 'connected' }
        : output);
    } else process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  if (command === 'export-review-mp4' && typeof flags.pack === 'string' && flags.pack.trim()) {
    const packPath = flags.pack.trim();
    const outPath = typeof flags.out === 'string' && flags.out.trim()
      ? flags.out.trim()
      : `${basename(packPath, '.zip')}-review.mp4`;
    const subtitles = flags['no-subtitles'] === true
      ? false
      : parseOptionalBool(flags.subtitles) ?? true;
    result = await renderReviewMp4FromPack({
      packPath,
      outputPath: outPath,
      ...(typeof flags.watermark === 'string' && flags.watermark.trim() ? { watermark: flags.watermark.trim() } : {}),
      subtitles,
      ...(flags.fps !== undefined ? { fps: Number(flags.fps) } : {}),
      ...(typeof flags.ffmpeg === 'string' ? { ffmpegPath: flags.ffmpeg } : {}),
      ...(typeof flags.ffprobe === 'string' ? { ffprobePath: flags.ffprobe } : {}),
      forceOverlay: flags['force-overlay'] === true,
      dryRun: flags['dry-run'] === true,
    });
    if (machineOutput) writeJson(successOutput(command, result, result, flags));
    else process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  if (command === 'split-shots' && unitIdCount > 0) {
    const id = flags['unit-id'];
    if (unitIdCount !== 1 || typeof id !== 'string' || !id.trim()) {
      const message = '--unit-id 需要且只能传一个非空单元 ID。';
      if (!machineOutput) throw new Error(message);
      const output = failureOutput(command, new Error());
      writeJson({ ...output, error: { ...output.error, message, fieldPath: 'unitId' } });
      process.exitCode = 1;
      return;
    }
  }

  const configured = command === "check-frames" && flags.execute === undefined ? {} : await loadCreatorConfig({
    ...(typeof flags.config === 'string' ? { configPath: flags.config } : {}),
  });
  const client = createMakucutClient({
    baseUrl:
      (typeof flags['base-url'] === 'string' && flags['base-url']) ||
      configured.baseUrl ||
      process.env.MAKUCUT_BASE_URL ||
      DEFAULT_BASE_URL,
    token: configured.token || process.env.MAKUCUT_TOKEN || '',
    basicAuth:
      (typeof flags['basic-auth'] === 'string' && flags['basic-auth']) ||
      configured.basicAuth ||
      process.env.MAKUCUT_BASIC_AUTH ||
      '',
  });

  if (TRANSFER_COMMANDS.includes(command)) {
    result = await runTransfer(command, flags, requireFlag);
    if (result.consistent === false) {
      writeJson(transferMismatchOutput(command, result));
      process.exitCode = 2;
      return;
    }
  } else if (WORKFLOW_COMMANDS.includes(command)) {
    const frames = command === 'render-shot-frames';
    if (frames && (flags['unit-id'] === true || flags.json === true || flags['json-file'] === true ||
        (flags.json !== undefined && flags['json-file'] !== undefined) ||
        ['shot-ids', 'shot-id', 'shotIds'].some(key => flags[key] !== undefined))) {
      throw new Error('Provide a valid --unit-id and use one JSON object for shotIds.');
    }
    const payload = await readJsonPayload(flags, command === 'generate-ideas', frames ? parseTableJson : JSON.parse);
    if (command === 'generate-music' && typeof flags.file === 'string') payload.filePath = flags.file;
    if (command === 'generate-subtitles') {
      if (typeof flags.source === 'string' && payload.source === undefined) payload.source = flags.source;
      if (typeof flags.language === 'string' && payload.language === undefined) payload.language = flags.language;
      if (flags['preserve-script-text'] === true && payload.preserveScriptText === undefined) {
        payload.preserveScriptText = true;
      }
      if (flags['overwrite-script-text'] === true && payload.overwriteScriptText === undefined) {
        payload.overwriteScriptText = true;
      }
    }
    songSubmission = command === 'generate-music' && payload.kind === 'song' && payload.filePath === undefined;
    const inlineLocalResult = typeof flags['local-result-file'] === 'string'
      ? JSON.parse(await readFile(flags['local-result-file'], 'utf8'))
      : undefined;
    let poll;
    if (flags['no-wait'] === true) poll = false;
    else if (flags['interval-ms'] || flags['timeout-ms']) {
      poll = { intervalMs: flags['interval-ms'], timeoutMs: flags['timeout-ms'] };
    }
    result = await client.workflows[command]({
      workId: command === 'generate-ideas' ? undefined : requireFlag(flags, 'work-id', positionals[0]),
      unitId: typeof flags['unit-id'] === 'string' ? flags['unit-id'] : undefined,
      revision: parseRevision(flags),
      executionMode: flags['execution-mode'],
      creativeEngineMode: flags['creative-engine-mode'],
      billingMode: payload?.billingMode,
      payload,
      localResult: inlineLocalResult,
      poll,
    });
  } else switch (command) {
    case 'manifest':
      result = await client.getManifest();
      break;
    case 'whoami':
      result = await client.whoami();
      break;
    case 'membership':
      result = await client.getMembership();
      break;
    case 'download-media': {
      const workId = requireFlag(flags, 'work-id');
      const file = requireFlag(flags, 'file');
      const outPath = requireFlag(flags, 'out');
      const downloaded = await client.downloadMedia(workId, file);
      await writeFile(outPath, downloaded.bytes);
      result = {
        ok: true,
        workId,
        file,
        out: outPath,
        byteSize: downloaded.byteSize,
        contentType: downloaded.contentType,
      };
      break;
    }
    case 'compare-srt':
    case 'preflight-srt':
    case 'save-srt':
    case 'export-srt':
      result = await runSrt(client,command,requireFlag(flags,'work-id'),command==='export-srt'
        ? {out:requireFlag(flags,'out')}
        : {file:requireFlag(flags,'file'),...(command==='save-srt' && {
          revision:parseRevision(flags,true),digest:requireFlag(flags,'digest'),saveDraft:flags['save-draft'],
        })});
      break;
    case 'list-presets':
      result = await client.listPresets();
      break;
    case 'create-preset':
    case 'update-preset': {
      const preset = checkPreset(await readJsonPayload(flags, true, parseTableJson));
      const key = requireFlag(flags, 'idempotency-key');
      result = command === 'create-preset'
        ? await client.createPreset(preset, key)
        : await client.updatePreset(requireFlag(flags, 'preset-id'), parseRevision(flags, true), preset, key);
      break;
    }
    case 'apply-preset': {
      const allowed = new Set(['library', 'preset-id', 'version', 'work-id', 'revision', 'field', 'shot-id',
        'replace-manual', 'confirm', 'idempotency-key', 'change-digest', 'locale', 'base-url', 'config',
        'basic-auth', 'output', 'quiet', 'select']);
      for (const option of Object.keys(flags)) {
        if (!allowed.has(option)) throw Error('Unknown apply-preset option: --' + option);
      }
      if (positionals.length) throw Error('Use named options for apply-preset.');
      const version = Number(requireFlag(flags, 'version'));
      if (!Number.isSafeInteger(version) || version < 1) throw Error('Expected a positive --version.');
      for (const flag of ['confirm', 'replace-manual']) {
        if (flag in flags && flags[flag] !== true) throw Error('Use --' + flag + ' without a value.');
      }
      result = await applyPreset(client, {
        library: requireFlag(flags, 'library'), id: requireFlag(flags, 'preset-id'), version,
        workId: requireFlag(flags, 'work-id'), revision: parseRevision(flags, true),
        field: 'field' in flags ? requireFlag(flags, 'field') : undefined,
        shotId: 'shot-id' in flags ? requireFlag(flags, 'shot-id') : undefined,
        locale: flags.locale ?? 'zh-CN', confirm: flags.confirm === true, replace: flags['replace-manual'] === true,
        key: flags.confirm ? requireFlag(flags, 'idempotency-key') : undefined, digest: flags['change-digest'],
      });
      break;
    }
    case 'compare-card':
      result = await compareCard(client, flags);
      break;
    case 'mv-presets':
      result = await client.getMvPresets(flags.locale ?? 'zh-CN', flags['pipeline-id']);
      break;
    case 'prepare-frames':
      result = await (await import('./makucut-frames.mjs')).prepareFrames(client, flags);
      break;
    case 'check-frames':
      result = await (await import('./makucut-frames.mjs')).checkFrames(client, flags);
      break;
    case 'reference-prompts':
      try {
        result = await client.getReferencePrompts(requireFlag(flags, 'work-id', positionals[0]), {
          stage: typeof flags.stage === 'string' && flags.stage.trim() ? flags.stage.trim() : 'outline',
          ...(typeof flags['unit-id'] === 'string' && flags['unit-id'].trim() ? { unitId: flags['unit-id'].trim() } : {}),
          ...(typeof flags['shot-id'] === 'string' && flags['shot-id'].trim() ? { shotId: flags['shot-id'].trim() } : {}),
        });
      } catch (err) {
        const reason =
          err?.context?.reason ??
          err?.details?.reason ??
          err?.data?.error?.context?.reason ??
          err?.body?.error?.context?.reason;
        if (err && (err.status === 403 || err.code === 'FORBIDDEN') && reason === 'membership_required') {
          result = {
            available: false,
            reason: 'membership_required',
            message: '当前账号无权读取平台参考提示词（仅限有效会员）；您仍可直接一键生成或自行编写提示词。',
          };
        } else {
          throw err;
        }
      }
      break;
    case 'export-table': {
      const scope = requireFlag(flags, 'scope');
      if (!['outline', 'units', 'shots'].includes(scope)) throw new Error('Use outline, units or shots.');
      result = await client.exportTable(requireFlag(flags, 'work-id'), scope);
      break;
    }
    case 'preflight-table':
    case 'apply-table':
    case 'complete-shots':
    case 'estimate-shots': {
      const workId = requireFlag(flags, 'work-id');
      const payload = await readJsonPayload(flags, true, parseTableJson);
      if (command === 'apply-table') {
        result = await client.applyTable(workId, payload, requireFlag(flags, 'idempotency-key'));
      } else if (command === 'preflight-table') {
        result = await client.preflightTable(workId, payload.document ?? payload);
      } else if (command === 'estimate-shots') {
        result = await client.estimateShots(workId, requireFlag(flags, 'unit-id'), payload);
      } else if (Array.isArray(payload)) {
        const selectedUnitId = requireFlag(flags, 'unit-id');
        const { document } = await client.exportTable(workId, 'shots');
        if (document.data.shots.length) throw new Error('Existing shots require a full exported document with stable IDs.');
        document.data.shots = payload.map(row => ({ params: {}, framePrompts: {}, ...row }));
        result = await client.completeShots(workId, { document, selectedUnitId, matching: 'basic' });
      } else {
        result = await client.completeShots(workId, payload);
      }
      break;
    }
    case 'presets':
      result = await client.getPresets();
      break;
    case 'list-works':
      result = await client.listWorks();
      break;
    case 'get-work': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      result = await client.getWork(workId);
      break;
    }
    case 'state':
      result = await client.getAgentState(requireFlag(flags, 'work-id', positionals[0]));
      break;
    case 'preview-manifest':
      result = await client.getPreviewManifest(requireFlag(flags, 'work-id', positionals[0]));
      break;
    case 'quote': {
      const payload = await readJsonPayload(flags, true, parseTableJson);
      if (Object.hasOwn(payload, 'frameScope')) {
        if (payload.capability !== 'shot_frame' || payload.mode !== 'platform' || !payload.frameScope?.unitId ||
            !Number.isSafeInteger(payload.frameScope.revision)) throw new Error('Invalid platform frameScope.');
        const { unitId, revision, scope, shotIds, frameRole } = payload.frameScope;
        result = await client.workflows['render-shot-frames']({ workId: payload.workId, unitId, revision,
          executionMode: 'platform', expectedCount: payload.count, payload: { scope, frameRole, ...(shotIds !== undefined && { shotIds }) } });
      } else result = await client.quote(payload);
      break;
    }
    case 'asr-quota': {
      result = await client.getAsrQuota();
      break;
    }
    case 'payments-catalog': {
      result = await client.getPaymentsCatalog();
      break;
    }
    case 'create-checkout': {
      const sku = requireFlag(flags, 'sku');
      const returnUrl =
        typeof flags['return-url'] === 'string' && flags['return-url'].trim()
          ? flags['return-url'].trim()
          : '/me';
      const origin = typeof flags.origin === 'string' && flags.origin.trim() ? flags.origin.trim() : undefined;
      result = await client.createCheckout({ sku, returnUrl, origin });
      break;
    }
    case 'create-work': {
      const payload = await readJsonPayload(flags, true);
      result = await client.createWork(payload);
      break;
    }
    case 'patch-work': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      if (payload.publicSummary != null &&
          (typeof payload.publicSummary !== 'string' || payload.publicSummary.trim().length > 300))
        throw new Error('publicSummary must be plain text up to 300 characters or null.');
      result = await client.patchWork(workId, revision, payload,
        'idempotency-key' in flags ? requireFlag(flags, 'idempotency-key') : undefined);
      break;
    }
    case 'delete-work': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      result = await client.deleteWork(workId);
      break;
    }
    case 'create-unit': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.createUnit(workId, revision, payload);
      break;
    }
    case 'patch-unit': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.patchUnit(workId, unitId, revision, payload);
      break;
    }
    case 'upsert-unit': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = typeof flags['unit-id'] === 'string' ? flags['unit-id'].trim() : '';
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = unitId
        ? await client.patchUnit(workId, unitId, revision, payload)
        : await client.createUnit(workId, revision, payload);
      break;
    }
    case 'delete-unit': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const revision = parseRevision(flags, true);
      result = await client.deleteUnit(workId, unitId, revision);
      break;
    }
    case 'reorder-units': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.reorderUnits(workId, revision, payload);
      break;
    }
    case 'set-recipe': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.setRecipe(workId, unitId, revision, payload);
      break;
    }
    case 'create-shot': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.createShot(workId, unitId, revision, payload);
      break;
    }
    case 'patch-shot': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const shotId = requireFlag(flags, 'shot-id', positionals[2]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.patchShot(workId, unitId, shotId, revision, payload);
      break;
    }
    case 'upsert-shot': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const shotId = typeof flags['shot-id'] === 'string' ? flags['shot-id'].trim() : '';
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = shotId
        ? await client.patchShot(workId, unitId, shotId, revision, payload)
        : await client.createShot(workId, unitId, revision, payload);
      break;
    }
    case 'delete-shot': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const shotId = requireFlag(flags, 'shot-id', positionals[2]);
      const revision = parseRevision(flags, true);
      result = await client.deleteShot(workId, unitId, shotId, revision);
      break;
    }
    case 'reorder-shots': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.reorderShots(workId, unitId, revision, payload);
      break;
    }
    case 'set-poster': {
      const workId = requireFlag(flags,'work-id',positionals[0]);
      const aspect = requireFlag(flags,'aspect');
      result = await client.setPoster(workId,aspect,{
        revision:parseRevision(flags,false),file:flags.file,shotId:flags['shot-id'],frame:flags.frame,clear:flags.clear,
      });
      break;
    }
    case 'upload-shot': {
      if (flags.pack !== undefined || flags.key !== undefined) {
        result = await (await import('./makucut-frames.mjs')).uploadFrame(client, flags);
        break;
      }
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const shotId = requireFlag(flags, 'shot-id', positionals[2]);
      const filePath = requireFlag(flags, 'file');
      const revision = parseRevision(flags, false);
      const slot = typeof flags.slot === 'string' ? flags.slot.trim() : undefined;
      result = await client.uploadShotMedia(workId, unitId, shotId, filePath, { revision, slot });
      break;
    }
    case 'patch-asset': {
      if ((flags.save !== undefined && flags.save !== true) ||
          (flags.json !== undefined && flags['json-file'] !== undefined)) {
        throw new Error('Use one JSON input. Only standalone --save writes the asset.');
      }
      result = await client.editAssetText(requireFlag(flags,'work-id'), requireFlag(flags,'asset-id'),
        parseRevision(flags,true), await readJsonPayload(flags,true), flags.save === true);
      break;
    }
    case 'create-asset': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.createAsset(workId, revision, payload);
      break;
    }
    case 'upload-asset': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const assetId = requireFlag(flags, 'asset-id', positionals[1]);
      const filePath = requireFlag(flags, 'file');
      const revision = parseRevision(flags, false);
      const role = typeof flags.role === 'string' ? flags.role.trim() : undefined;
      const view = typeof flags.view === 'string' ? flags.view.trim() : undefined;
      const kind = typeof flags.kind === 'string' ? flags.kind.trim() : undefined;
      const replaceFileId =
        typeof flags['replace-file-id'] === 'string' ? flags['replace-file-id'].trim() : undefined;
      result = await client.uploadAssetFile(workId, assetId, filePath, {
        revision,
        role,
        view,
        kind,
        replaceFileId,
      });
      break;
    }
    case 'list-recordings':
      result = await client.listRecordings(requireFlag(flags, 'work-id'));
      break;
    case 'upload-recording':
      result = await client.uploadRecording(requireFlag(flags, 'work-id'), requireFlag(flags, 'file'), {
        type: requireFlag(flags, 'type'), revision: parseRevision(flags, true),
        idempotencyKey: requireFlag(flags, 'idempotency-key'),
      });
      break;
    case 'preview-recording':
    case 'adopt-recording': {
      const workId = requireFlag(flags, 'work-id');
      const selection = { candidateId: requireFlag(flags, 'candidate-id'), fileId: requireFlag(flags, 'file-id') };
      if (command === 'preview-recording') {
        const out = requireFlag(flags, 'out');
        const { bytes, ...info } = await client.previewRecording(workId, selection);
        await writeFile(out, bytes, { flag: 'wx', mode: 0o600 });
        result = { ...info, out };
      } else {
        result = await client.adoptRecording(workId, { ...selection, revision: parseRevision(flags, true),
          idempotencyKey: requireFlag(flags, 'idempotency-key'), confirm: flags.confirm === true });
      }
      break;
    }
    case 'upload-audio': {
      if ('disposition' in flags || 'type' in flags) throw new Error('Use upload-recording for candidates.');
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const kind = requireFlag(flags, 'kind');
      const filePath = requireFlag(flags, 'file');
      const revision = parseRevision(flags, false);
      result = await client.uploadAudioFile(workId, filePath, { kind, revision });
      break;
    }
    case 'export-video-pack': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, false);
      const payload = await readJsonPayload(flags, false);
      const out = flags.out === undefined ? null : requireFlag(flags, 'out');
      result = await client.exportVideoPack(workId, revision, payload);
      if (out) {
        const jobId = result?.job?.id;
        if (!jobId) throw Error('Missing video pack job ID');
        const done = await client.waitJob(jobId);
        if (done?.job?.status !== 'succeeded') throw Error('Check video pack job ' + jobId);
        const bytes = await client.downloadVideoPack(workId, jobId);
        await writeFile(out, bytes, {flag:'wx',mode:0o600});
        result = {...done, outputPath:out, byteSize:bytes.length};
      }
      break;
    }
    case 'export-review-mp4': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, false);
      const outPath = typeof flags.out === 'string' && flags.out.trim()
        ? flags.out.trim()
        : `${workId}-review.mp4`;
      const subtitles = flags['no-subtitles'] === true
        ? false
        : parseOptionalBool(flags.subtitles) ?? true;
      const queued = await client.exportVideoPack(workId, revision, {
        includeRawAudio: true,
        includeSubtitles: subtitles,
      });
      const jobId = queued?.job?.id;
      if (!jobId) throw new Error('export-video-pack did not return job.id');
      const done = await client.waitJob(jobId);
      if (done?.job?.status !== 'succeeded') {
        throw new Error(`export-video-pack job ${jobId} did not succeed: ${done?.job?.status ?? 'unknown'}`);
      }
      const zipBytes = await client.downloadVideoPack(workId, jobId);
      const tempDir = await mkdtemp(join(tmpdir(), 'makucut-cli-pack-'));
      try {
        const tempPack = join(tempDir, `${workId}.zip`);
        await writeFile(tempPack, zipBytes);
        result = await renderReviewMp4FromPack({
          packPath: tempPack,
          outputPath: outPath,
          ...(typeof flags.watermark === 'string' && flags.watermark.trim() ? { watermark: flags.watermark.trim() } : {}),
          subtitles,
          ...(flags.fps !== undefined ? { fps: Number(flags.fps) } : {}),
          ...(typeof flags.ffmpeg === 'string' ? { ffmpegPath: flags.ffmpeg } : {}),
          ...(typeof flags.ffprobe === 'string' ? { ffprobePath: flags.ffprobe } : {}),
          forceOverlay: flags['force-overlay'] === true,
          dryRun: flags['dry-run'] === true,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
      break;
    }
    case 'submit-candidate': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, false);
      result = await client.submitCandidate(workId, revision, payload);
      break;
    }
    case 'update-sharing': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const hasJson = typeof flags.json === 'string' || typeof flags['json-file'] === 'string';
      const basePayload = hasJson ? await readJsonPayload(flags, true) : {};
      const payload = { ...basePayload };
      if (typeof flags.visibility === 'string' && flags.visibility.trim()) {
        payload.visibility = flags.visibility.trim();
      }
      const allowDownload = parseOptionalBool(flags['allow-download']);
      if (allowDownload !== undefined) {
        payload.allowDownloadAndCopy = allowDownload;
      } else if (!hasJson && payload.allowDownloadAndCopy === undefined) {
        payload.allowDownloadAndCopy = false;
      }
      const consentConfirmed = parseOptionalBool(flags['consent-confirmed']);
      if (consentConfirmed !== undefined) {
        payload.consentConfirmed = consentConfirmed;
      }
      if (typeof flags['access-code'] === 'string' && flags['access-code'].trim()) {
        payload.accessCode = flags['access-code'].trim();
      }
      if (!payload.visibility) {
        throw new Error(
          'Missing sharing visibility: pass --visibility h5_only|public_materials|code_materials or --json \'{...}\'',
        );
      }
      result = await client.updateSharing(workId, payload);
      break;
    }
    case 'refine-outline': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      result = await client.refineOutline(workId, revision, payload);
      break;
    }
    case 'split-units': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, false);
      result = await client.splitUnits(workId, revision, payload);
      break;
    }
    case 'generate-assets': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, false);
      result = await client.generateAssetsBatch(workId, revision, payload);
      break;
    }
    case 'generate-shots': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const unitId = requireFlag(flags, 'unit-id', positionals[1]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true, parseTableJson);
      if (payload.mode === 'frames_only') {
        if (payload.billingMode && payload.billingMode !== 'platform') throw new Error('Use render-shot-frames for Local Worker.');
        result = await client.workflows['render-shot-frames']({ workId, unitId, revision, rawJob: true,
          executionMode: 'platform', payload: { frameRole: 'start', ...payload } });
      } else result = await client.generateShots(workId, unitId, revision, payload);
      break;
    }
    case 'generate-audio': {
      const workId = requireFlag(flags, 'work-id', positionals[0]);
      const revision = parseRevision(flags, true);
      const payload = await readJsonPayload(flags, true);
      songSubmission = payload.kind === 'song';
      if (songSubmission && flags['execution-mode'] !== undefined && flags['execution-mode'] !== 'platform') {
        throw new Error('For a local song use upload-audio --kind voice.');
      }
      result = await client.generateAudio(workId, revision, payload);
      break;
    }
    case 'get-job': {
      const jobId = requireFlag(flags, 'job-id', positionals[0]);
      result = jobId.startsWith('wjb_')
        ? await client.getLocalWorkerJob(requireFlag(flags, 'work-id'), jobId)
        : await client.getJob(jobId);
      break;
    }
    case 'wait-job': {
      const jobId = requireFlag(flags, 'job-id', positionals[0]);
      const intervalMs = flags['interval-ms'] ? Number(flags['interval-ms']) : undefined;
      const timeoutMs = flags['timeout-ms'] ? Number(flags['timeout-ms']) : undefined;
      result = jobId.startsWith('wjb_')
        ? await client.waitLocalWorkerJob(requireFlag(flags, 'work-id'), jobId, { intervalMs, timeoutMs })
        : await client.waitJob(jobId, { intervalMs, timeoutMs });
      break;
    }
    default:
      throw new Error(`Unknown command: ${command}. Run with --help to see available commands.`);
  }

  if (machineOutput) {
    const data = typeof flags.select === 'string' && flags.select.trim()
      ? selectPath(result, flags.select.trim()) ?? null
      : flags.quiet ? summarizeResult(result) : result;
    const output = successOutput(command, result, data, flags);
    writeJson(command === 'whoami'
      ? {
          ...output,
          authenticated: result?.authenticated === true,
          ...(result?.delegation
            ? {
                delegation: {
                  capabilities: result.delegation.capabilities ?? [],
                  allowedModes: result.delegation.allowedModes ?? [],
                },
              }
            : {}),
        }
      : output);
    if (!output.ok) process.exitCode = 2;
    return;
  }

  if (typeof flags.select === 'string' && flags.select.trim()) {
    const selected = selectPath(result, flags.select.trim());
    if (selected === undefined) {
      process.stdout.write('null\n');
    } else if (typeof selected === 'string' || typeof selected === 'number' || typeof selected === 'boolean') {
      process.stdout.write(`${String(selected)}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(selected, null, 2)}\n`);
    }
  } else if (flags.quiet) {
    process.stdout.write(`${JSON.stringify(summarizeResult(result), null, 2)}\n`);
  } else {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  }
  const failed = (value) => value && (value.needsReconcile || value.timedOut || value.status === 'failed' || value.status === 'cancelled');
  if (failed(result) || result?.jobs?.some(failed)) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  if (machineOutput) {
    writeJson(failureOutput(command, err));
    process.exitCode = 1;
    return;
  }
  if (err instanceof MakucutApiError) {
    process.stderr.write(
      `[MakucutApiError ${err.status} ${err.code}] ${err.message}${
        Object.keys(err.context).length > 0 ? ` ${JSON.stringify(err.context)}` : ''
      }\n`,
    );
  } else {
    process.stderr.write(`[Error] ${err instanceof Error ? err.message : String(err)}\n`);
  }
  process.exitCode = 1;
});
