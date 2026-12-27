import { homedir } from 'node:os';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const CONFIG_KEYS = ['MAKUCUT_BASE_URL', 'MAKUCUT_TOKEN', 'MAKUCUT_BASIC_AUTH'];

export function defaultCreatorConfigPath(env = process.env) {
  const configHome = env.XDG_CONFIG_HOME?.trim();
  return configHome
    ? join(configHome, 'makucut', 'creator.env')
    : join(env.HOME?.trim() || homedir(), '.config', 'makucut', 'creator.env');
}

function unquote(value) {
  const raw = value.trim();
  if (raw.length >= 2 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))) {
    const inner = raw.slice(1, -1);
    return raw.startsWith('"') ? JSON.parse(`"${inner.replaceAll('"', '\\"')}"`) : inner;
  }
  return raw;
}

export function parseCreatorEnv(raw) {
  const values = {};
  for (const line of raw.split(/\r?\n/u)) {
    const match = line.match(/^\s*(?:export\s+)?(MAKUCUT_[A-Z0-9_]+)\s*=\s*(.*)$/u);
    if (!match) continue;
    const [, key, value] = match;
    if (!CONFIG_KEYS.includes(key)) continue;
    try {
      values[key] = unquote(value);
    } catch {
      // Ignore an invalid value; the missing key falls through to process env.
    }
  }
  return values;
}

export async function loadCreatorConfig(options = {}) {
  const env = options.env ?? process.env;
  const configPath = options.configPath ?? defaultCreatorConfigPath(env);
  let saved = {};
  try {
    saved = parseCreatorEnv(await readFile(configPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const hasSavedKeys = CONFIG_KEYS.some((key) => Boolean(saved[key]?.trim()));
  const hasTestEnv = Object.entries(env).some(
    ([key, val]) => key.startsWith('MAKUCUT_TEST_') && Boolean(val?.trim()),
  );
  if (hasSavedKeys && hasTestEnv && configPath !== '/dev/null') {
    const warn = options.warn ?? ((message) => console.error(message));
    warn(
      `[makucut] Warning: MAKUCUT_TEST_* env vars are set, but saved config (${configPath}) takes precedence. Use --config /dev/null or clear saved keys to avoid unintended overrides.`,
    );
  }

  const value = (savedValue, envName) => savedValue?.trim() || env[envName]?.trim() || '';
  return {
    configPath,
    baseUrl: value(saved.MAKUCUT_BASE_URL, 'MAKUCUT_BASE_URL'),
    token: value(saved.MAKUCUT_TOKEN, 'MAKUCUT_TOKEN'),
    basicAuth: value(saved.MAKUCUT_BASIC_AUTH, 'MAKUCUT_BASIC_AUTH'),
  };
}

function quotedEnvValue(value) {
  return JSON.stringify(String(value).trim());
}

export function updateCreatorEnv(raw, values) {
  const lines = raw.length > 0 ? raw.split(/\r?\n/u) : [
    '# Makucut Creator connection. Keep this file private.',
    'MAKUCUT_BASE_URL="https://makucut.com"',
    'MAKUCUT_TOKEN=""',
  ];
  const remaining = new Set(Object.keys(values));
  const updated = lines.map((line) => {
    const match = line.match(/^(\s*(?:export\s+)?(MAKUCUT_[A-Z0-9_]+)\s*=).*$/u);
    if (!match || !Object.hasOwn(values, match[2])) return line;
    remaining.delete(match[2]);
    return `${match[1]}${quotedEnvValue(values[match[2]])}`;
  });

  for (const [key, value] of Object.entries(values)) {
    if (remaining.has(key)) updated.push(`${key}=${quotedEnvValue(value)}`);
  }
  if (updated.at(-1) !== '') updated.push('');
  return updated.join('\n');
}

export async function saveCreatorConfig(values, options = {}) {
  const env = options.env ?? process.env;
  const configPath = options.configPath ?? defaultCreatorConfigPath(env);
  let raw = '';
  try {
    raw = await readFile(configPath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  await mkdir(dirname(configPath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${configPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, updateCreatorEnv(raw, values), { encoding: 'utf8', mode: 0o600 });
  await rename(temporaryPath, configPath);
  return configPath;
}
