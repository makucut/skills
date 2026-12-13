import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  defaultCreatorConfigPath,
  loadCreatorConfig,
  parseCreatorEnv,
  saveCreatorConfig,
  updateCreatorEnv,
} from '../scripts/makucut-config.mjs';

test('parses quoted and exported creator config values', () => {
  assert.deepEqual(parseCreatorEnv([
    'export MAKUCUT_BASE_URL="https://makucut.com"',
    "MAKUCUT_TOKEN='mc_dlg_test-token'",
    'MAKUCUT_BASIC_AUTH=user:pass',
    '# comment',
    'OTHER_SECRET=ignored',
  ].join('\n')), {
    MAKUCUT_BASE_URL: 'https://makucut.com',
    MAKUCUT_TOKEN: 'mc_dlg_test-token',
    MAKUCUT_BASIC_AUTH: 'user:pass',
  });
});

test('updates connection values while preserving unrelated lines', () => {
  const updated = updateCreatorEnv([
    '# private connection',
    'MAKUCUT_TOKEN="old-token"',
    'MAKUCUT_BASIC_AUTH="user:pass"',
    'OTHER_SETTING="keep-me"',
  ].join('\n'), { MAKUCUT_TOKEN: 'new-token' });

  assert.match(updated, /# private connection/);
  assert.match(updated, /MAKUCUT_TOKEN="new-token"/);
  assert.match(updated, /MAKUCUT_BASIC_AUTH="user:pass"/);
  assert.match(updated, /OTHER_SETTING="keep-me"/);
  assert.doesNotMatch(updated, /old-token/);
});

test('clears saved Basic Auth when switching connection without explicit credentials', () => {
  const updated = updateCreatorEnv([
    '# private connection',
    'MAKUCUT_BASE_URL="https://staging.example"',
    'MAKUCUT_TOKEN="mc_dlg_old"',
    'MAKUCUT_BASIC_AUTH="staging-user:staging-pass"',
  ].join('\n'), {
    MAKUCUT_BASE_URL: 'https://makucut.com',
    MAKUCUT_TOKEN: 'mc_dlg_new',
    MAKUCUT_BASIC_AUTH: '',
  });

  assert.match(updated, /MAKUCUT_BASE_URL="https:\/\/makucut\.com"/);
  assert.match(updated, /MAKUCUT_BASIC_AUTH=""\n?/);
});

test('saved connection values take precedence over legacy environment variables', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'makucut-creator-config-'));
  const configPath = join(directory, 'creator.env');
  try {
    await saveCreatorConfig({
      MAKUCUT_BASE_URL: 'https://saved.example',
      MAKUCUT_TOKEN: 'mc_dlg_saved-token',
    }, { configPath });

    const config = await loadCreatorConfig({
      configPath,
      env: {
        MAKUCUT_BASE_URL: 'https://legacy.example',
        MAKUCUT_TOKEN: 'mc_dlg_legacy-token',
        MAKUCUT_BASIC_AUTH: 'legacy-user:legacy-pass',
      },
    });

    assert.equal(config.baseUrl, 'https://saved.example');
    assert.equal(config.token, 'mc_dlg_saved-token');
    assert.equal(config.basicAuth, 'legacy-user:legacy-pass');
    assert.equal(config.configPath, configPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('uses XDG config home by default', () => {
  assert.equal(
    defaultCreatorConfigPath({ XDG_CONFIG_HOME: '/tmp/config', HOME: '/home/tester' }),
    '/tmp/config/makucut/creator.env',
  );
  assert.equal(
    defaultCreatorConfigPath({ HOME: '/home/tester' }),
    '/home/tester/.config/makucut/creator.env',
  );
});
