import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { newerCheckoutHint } from './choice.mjs';
import { commit, git, projectWithRemote, write } from './testing.mjs';

function installedBefore(context, commits) {
  const { root, remote, project, first } = projectWithRemote(context);
  const installed = path.join(root, 'installed');
  git(root, 'clone', '--quiet', remote, installed);
  for (let count = 0; count < commits; count += 1) commit(remote, { 'version.txt': `newer ${count}` });
  git(project, 'pull', '--quiet');
  return { root, remote, project, installed, first };
}

test('a pulled main that is newer than the installed version is named with the command that helps', (context) => {
  const { project, installed, first } = installedBefore(context, 2);
  const hint = newerCheckoutHint(project, installed);
  assert.ok(hint.includes(first.slice(0, 7)) && hint.includes(`${project} is 2 commits newer`), hint);
  assert.ok(hint.endsWith('npm run update'), hint);
});

const SILENT = {
  'has the same commit': ({ installed }) => git(installed, 'pull', '--quiet'),
  'is older': ({ remote, project, installed, first }) => {
    commit(remote, { 'version.txt': 'newest' });
    git(installed, 'pull', '--quiet');
    git(project, 'reset', '--quiet', '--hard', first);
  },
  'is on another branch': ({ project }) => git(project, 'switch', '--quiet', '--create', 'work'),
  'has no branch': ({ project }) => git(project, 'switch', '--quiet', '--detach'),
  'has changed files': ({ project }) => write(project, { 'version.txt': 'changed' }),
  'has a commit that an update cannot bring': ({ project }) => commit(project, { 'version.txt': 'not pushed' }),
  'does not know the installed commit': ({ installed }) => commit(installed, { 'version.txt': 'unknown' }),
};

for (const [state, change] of Object.entries(SILENT)) {
  test(`nothing is said about a checkout that ${state}`, (context) => {
    const world = installedBefore(context, 1);
    assert.ok(newerCheckoutHint(world.project, world.installed));
    change(world);
    assert.equal(newerCheckoutHint(world.project, world.installed), null);
  });
}

test('nothing is said about a folder without Git', (context) => {
  const { root, installed } = installedBefore(context, 1);
  assert.equal(newerCheckoutHint(root, installed), null);
});
