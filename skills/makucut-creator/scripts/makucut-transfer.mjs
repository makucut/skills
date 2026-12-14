import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, openAsBlob } from 'node:fs';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createMakucutClient, DEFAULT_BASE_URL } from './makucut-client.mjs';
import { defaultCreatorConfigPath, loadCreatorConfig } from './makucut-config.mjs';

export const TRANSFER_COMMANDS = ['export-work', 'import-work', 'verify-work', 'transfer-work'];

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

const digest = (value) => createHash('sha256').update(canonicalJson(value)).digest('hex');
const workIdPattern = /^wrk_[A-Za-z0-9_-]{8,32}$/u;
const fileIdPattern = /^med_[A-Za-z0-9_-]{8,32}$/u;
const hashPattern = /^[a-f0-9]{64}$/u;

function checkManifest(bundle) {
  if (bundle?.version !== 1 || !Array.isArray(bundle.files) || !workIdPattern.test(bundle.work?.id)) {
    throw new Error('Invalid work transfer bundle version or source work.');
  }
  const ids = new Set();
  for (const file of bundle.files) {
    if (!fileIdPattern.test(file?.fileId) || ids.has(file.fileId) || !hashPattern.test(file.sha256) ||
        !Number.isSafeInteger(file.byteSize) || file.byteSize <= 0) {
      throw new Error('The work transfer bundle contains an invalid media entry.');
    }
    ids.add(file.fileId);
  }
  return bundle;
}

async function mediaDir(directory, create = false) {
  const path = join(directory, 'media');
  if (create) await mkdir(path, { recursive: true });
  if (!(await lstat(path)).isDirectory()) throw new Error('The bundle media path must be a normal directory.');
  return path;
}

async function verifyFile(path, file) {
  const info = await lstat(path).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!info) return false;
  if (!info.isFile() || info.size !== file.byteSize) {
    throw new Error(`Media size does not match the bundle: ${file.fileId}.`);
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest('hex') !== file.sha256) throw new Error(`Media checksum does not match the bundle: ${file.fileId}.`);
  return true;
}

async function downloadFile(client, workId, file, path) {
  if (await verifyFile(path, file)) return;
  const temporary = path + '.' + randomUUID() + '.part';
  try {
    const response = await client.downloadTransferFile(workId, file.fileId);
    if (!response.body) throw new Error(`Source returned no bytes for ${file.fileId}.`);
    const hash = createHash('sha256');
    let bytes = 0;
    const validate = new Transform({
      transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > file.byteSize) callback(new Error(`Source media exceeds the declared size: ${file.fileId}.`));
        else {
          hash.update(chunk);
          callback(null, chunk);
        }
      },
    });
    await pipeline(Readable.fromWeb(response.body), validate, createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    if (bytes !== file.byteSize || hash.digest('hex') !== file.sha256) {
      throw new Error(`Source media checksum or size did not match: ${file.fileId}.`);
    }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function loadBundle(directory) {
  const path = join(directory, 'bundle.json');
  if (!(await lstat(path)).isFile()) throw new Error('bundle.json must be a normal file.');
  const bundle = checkManifest(JSON.parse(await readFile(path, 'utf8')));
  const media = await mediaDir(directory);
  for (const file of bundle.files) {
    if (!await verifyFile(join(media, file.fileId), file)) throw new Error(`Bundle is missing ${file.fileId}.`);
  }
  return { bundle, media };
}

export async function exportWork(client, workId, directory) {
  if (!workIdPattern.test(workId)) throw new Error('Pass a valid --work-id.');
  const bundle = checkManifest(await client.getTransferManifest(workId));
  const output = resolve(directory);
  await mkdir(output, { recursive: true, mode: 0o700 });
  const manifestPath = join(output, 'bundle.json');
  try {
    await writeFile(manifestPath, JSON.stringify(bundle, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    if (!(await lstat(manifestPath)).isFile() ||
        digest(checkManifest(JSON.parse(await readFile(manifestPath, 'utf8')))) !== digest(bundle)) {
      throw new Error('This folder already contains a different work snapshot.');
    }
  }

  const media = await mediaDir(output, true);
  for (const file of bundle.files) await downloadFile(client, workId, file, join(media, file.fileId));
  return {
    bundleId: digest(bundle), workId, revision: bundle.work.revision, directory: output,
    fileCount: bundle.files.length, byteSize: bundle.files.reduce((sum, file) => sum + file.byteSize, 0),
  };
}

export async function importWork(client, directory) {
  const { bundle, media } = await loadBundle(resolve(directory));
  const status = await client.beginTransfer(bundle);
  if (status.bundleId !== digest(bundle) || !workIdPattern.test(status.workId) || !Array.isArray(status.missingFiles)) {
    throw new Error('Target returned a transfer for a different bundle.');
  }
  const files = new Map(bundle.files.map((file) => [file.fileId, file]));
  let uploadedFiles = 0;
  try {
    for (const fileId of status.missingFiles) {
      const file = files.get(fileId);
      if (!file) throw new Error('Target requested a file outside the bundle.');
      const body = await openAsBlob(join(media, fileId), { type: 'application/octet-stream' });
      const uploaded = await client.uploadTransferFile(status.workId, fileId, body);
      if (!uploaded.reused) uploadedFiles++;
    }
    const report = await client.completeTransfer(status.workId);
    return { ...report, uploadedFiles, reusedFiles: bundle.files.length - uploadedFiles };
  } catch (error) {
    if (error && typeof error === 'object') {
      error.message += ` Target work ${status.workId}. Rerun import-work with the same bundle to resume.`;
    }
    throw error;
  }
}

export async function verifyWork(client, directory, workId) {
  if (!workIdPattern.test(workId)) throw new Error('Pass a valid --work-id.');
  const { bundle } = await loadBundle(resolve(directory));
  const report = await client.verifyTransfer(workId);
  if (report.bundleId !== digest(bundle)) throw new Error('The target work belongs to a different bundle.');
  return report;
}

async function transferClient(side, flags) {
  const env = 'MAKUCUT_' + side.toUpperCase();
  const nonblank = (value) => typeof value === 'string' ? value.trim() : '';
  const configPath = nonblank(flags[side + '-config']) || nonblank(flags.config) || defaultCreatorConfigPath();
  // Keep file and environment credentials separate so each can be matched to its own origin.
  const config = await loadCreatorConfig({ configPath, env: {} });
  const envUrl = nonblank(process.env.MAKUCUT_BASE_URL) || DEFAULT_BASE_URL;
  const configuredUrl = nonblank(flags[side + '-base-url']) || nonblank(process.env[env + '_BASE_URL']) ||
    nonblank(flags['base-url']) || config.baseUrl || envUrl;
  const url = new URL(configuredUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      (url.pathname && url.pathname !== '/')) {
    throw new Error('Use an HTTP(S) site origin without URL credentials, paths, or query parameters.');
  }
  const sameOrigin = (configured) => {
    try {
      return new URL(configured).origin === url.origin;
    } catch {
      return false;
    }
  };
  const matchesConfig = sameOrigin(config.baseUrl || DEFAULT_BASE_URL);
  const matchesEnv = sameOrigin(envUrl);
  const token = nonblank(process.env[env + '_TOKEN']) || (matchesConfig ? config.token : '') ||
    (matchesEnv ? nonblank(process.env.MAKUCUT_TOKEN) : '');
  const basicAuth = nonblank(process.env[env + '_BASIC_AUTH']) || (matchesConfig ? config.basicAuth : '') ||
    (matchesEnv ? nonblank(process.env.MAKUCUT_BASIC_AUTH) : '');
  if (!token) {
    throw new Error(`Set ${env}_TOKEN or pass --${side}-config with credentials for this origin.`);
  }
  return createMakucutClient({ baseUrl: url.origin, token, basicAuth });
}

export async function runTransfer(command, flags, requireFlag) {
  if (command === 'verify-work') {
    return verifyWork(await transferClient('target', flags), requireFlag(flags, 'bundle'), requireFlag(flags, 'work-id'));
  }
  if (command === 'import-work') {
    return importWork(await transferClient('target', flags), requireFlag(flags, 'bundle'));
  }
  const directory = requireFlag(flags, 'out');
  const target = command === 'transfer-work' ? await transferClient('target', flags) : null;
  const exported = await exportWork(await transferClient('source', flags), requireFlag(flags, 'work-id'), directory);
  if (!target) return exported;
  const imported = await importWork(target, directory);
  return { sourceWorkId: exported.workId, ...imported, directory: exported.directory };
}
