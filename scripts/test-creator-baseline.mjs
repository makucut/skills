import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { BASELINE, verifyBaseline } from './check-creator-baseline.mjs';

const REPO_ROOT = resolve(new URL('../', import.meta.url).pathname);

function makeTempDocsCopy(mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'makucut-baseline-test-'));
  for (const rel of ['README.md', 'README-cn.md', 'AGENTS.md']) {
    cpSync(resolve(REPO_ROOT, rel), join(dir, rel));
  }
  cpSync(resolve(REPO_ROOT, 'skills/makucut-creator'), join(dir, 'skills/makucut-creator'), { recursive: true });
  mutate(dir);
  return dir;
}

const helpText = () => execFileSync(process.execPath, [resolve(REPO_ROOT, 'skills/makucut-creator/scripts/makucut.mjs'), '--help'], {
  cwd: REPO_ROOT,
  encoding: 'utf8',
});

function expectDocsDrift(mutate, pattern) {
  const dir = makeTempDocsCopy(mutate);
  try {
    assert.throws(
      () => verifyBaseline({ root: dir, checkClean: false, overrideTree: BASELINE.tree, overrideFileCount: BASELINE.fileCount }),
      pattern,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('baseline passes on clean checkout', () => {
  const result = verifyBaseline({ root: REPO_ROOT });
  assert.equal(result.commands, BASELINE.commands);
  assert.equal(result.fileCount, BASELINE.fileCount);
});

test('fails on README.md current baseline command count drift', () => {
  expectDocsDrift(d => {
    const p = join(d, 'README.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace(`| Published install baseline | ${BASELINE.commands} |`, '| Published install baseline | 99 |'));
  }, /README\.md current command count drifted/);
});

test('fails on README-cn.md current baseline commit drift', () => {
  expectDocsDrift(d => {
    const p = join(d, 'README-cn.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace(`Creator sync \`${BASELINE.syncCommit}\` | 已发布安装基线`, 'Creator sync `0000000` | 已发布安装基线'));
  }, /README-cn\.md current baseline commit drifted/);
});

test('fails on AGENTS.md Baseline sync commit drift', () => {
  expectDocsDrift(d => {
    const p = join(d, 'AGENTS.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace(`Baseline: Creator sync \`${BASELINE.syncCommit}\``, 'Baseline: Creator sync `0000000`'));
  }, /AGENTS\.md Baseline sync commit drifted/);
});

test('fails on AGENTS.md tree hash drift', () => {
  expectDocsDrift(d => {
    const p = join(d, 'AGENTS.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace(`with \`${BASELINE.tree}\``, 'with `0000000000000000000000000000000000000000`'));
  }, /AGENTS\.md current tree drifted/);
});

test('fails on AGENTS.md file count drift', () => {
  expectDocsDrift(d => {
    const p = join(d, 'AGENTS.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace(`All ${BASELINE.fileCount} files match the reviewed release snapshot.`, 'All 20 files match the reviewed release snapshot.'));
  }, /AGENTS\.md file count drifted/);
});

test('fails on AGENTS.md expected command count drift', () => {
  expectDocsDrift(d => {
    const p = join(d, 'AGENTS.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace(`Expect ${BASELINE.commands} unique advertised commands`, 'Expect 68 unique advertised commands'));
  }, /AGENTS\.md Expect commands drifted/);
});

test('fails on CLI help vs dispatch same-count different-name drift', () => {
  const mutatedHelp = helpText().replace(/^  whoami(?= {2,}| --| \[--|\s+\()/m, '  whoami-renamed');
  assert.throws(
    () => verifyBaseline({ root: REPO_ROOT, overrideHelp: mutatedHelp }),
    /Help and CLI dispatch differ/,
  );
});

test('fails on Creator tree hash change drift', () => {
  assert.throws(
    () => verifyBaseline({ root: REPO_ROOT, overrideTree: '1111111111111111111111111111111111111111' }),
    /Review the new Creator tree before updating the baseline/,
  );
});
