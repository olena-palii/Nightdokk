import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkBranch, pushedBranches } from './branch-name.mjs';
import { TYPES } from './pr-title.mjs';

const SCRIPT = join(import.meta.dirname, 'branch-name.mjs');
const SHA = 'a'.repeat(40);
const NONE = '0'.repeat(40);

test('a Conventional Commits type and a short summary pass', () => {
  for (const type of TYPES) assert.deepEqual(checkBranch(`${type}/faster-checks-2`), [], type);
});

test('other names are rejected, and the message says how to rename the branch', () => {
  for (const name of [
    'claude/nightdokk-faster-checks-57e132',
    'nightdokk/3f2a',
    'feature/boards',
    'faster-checks',
    'main',
    'ci/',
    'ci/Faster-checks',
    'ci/faster_checks',
    'ci/faster--checks',
    'ci/faster-checks-',
    'ci/faster/checks',
    'ci: faster checks',
    'ci/faster-checks\nx',
    '',
  ]) {
    const problems = checkBranch(name).join('\n');
    assert.match(problems, /type\/short-summary/, name);
    assert.match(problems, /git branch -m/, name);
  }
});

test('a push is checked by the names it gives on the remote, except main and deleted branches', () => {
  const lines = [
    `refs/heads/local ${SHA} refs/heads/claude/pushed ${NONE}`,
    `HEAD ${SHA} refs/heads/ci/checks ${NONE}`,
    `refs/heads/main ${SHA} refs/heads/main ${NONE}`,
    `(delete) ${NONE} refs/heads/claude/old ${SHA}`,
    `refs/tags/v1 ${SHA} refs/tags/v1 ${NONE}`,
    '',
  ];
  assert.deepEqual(pushedBranches(lines.join('\n')), ['claude/pushed', 'ci/checks']);
});

test('the script fails on a bad name from CI or from a push, and passes a good one', () => {
  const run = (args, options) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', ...options });
  const ci = (BRANCH) => run([], { env: { ...process.env, BRANCH } });
  const push = (name) => run(['pre-push'], { input: `HEAD ${SHA} refs/heads/${name} ${NONE}\n` });
  for (const check of [ci, push]) {
    assert.equal(check('ci/faster-checks').status, 0);
    const rejected = check('claude/faster-checks');
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /git branch -m/);
  }
  assert.equal(ci('').status, 1);
});
