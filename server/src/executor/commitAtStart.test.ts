import path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { newLog } from '../test/devices.ts';
import { git, repository } from '../test/realExecutor.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { commitFile, commitTitled } from '../test/updates.ts';
import { commitAtStart } from './commitAtStart.ts';

it('the commit of the folder is read, whatever the environment says about repositories', () => {
  const [code, other] = [repository(), repository()];
  git(code, 'commit', '--allow-empty', '-q', '-m', 'only here');
  vi.stubEnv('GIT_OBJECT_DIRECTORY', path.join(other, '.git/objects'));
  onTestFinished(() => void vi.unstubAllEnvs());
  const log = newLog();
  const commit = commitAtStart(code, log);
  vi.unstubAllEnvs();
  expect(commit).toBe(git(code, 'rev-parse', 'HEAD'));
  expect(log.warning).not.toHaveBeenCalled();
});

it('a folder without a repository of its own has no version, and the log says so', () => {
  const log = newLog();
  const around = repository();
  commitFile(around, 'inside/code.py', 'first\n');
  const inside = path.join(around, 'inside');
  expect(commitAtStart(inside, log)).toBeNull();
  expect(log.warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('The running version of Nightdokk is unknown'));
});

it('a commit that the executor refuses is no version, and the log says so', () => {
  const code = temporaryFolder();
  git(code, 'init', '--quiet', '--object-format=sha256');
  expect(commitTitled(code, 'First')).toHaveLength(64);
  const log = newLog();
  expect(commitAtStart(code, log)).toBeNull();
  expect(log.warning).toHaveBeenCalledExactlyOnceWith(
    'The running version of Nightdokk is unknown: its commit does not have 40 hex digits',
  );
});
