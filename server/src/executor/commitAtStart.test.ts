import { expect, it, onTestFinished, vi } from 'vitest';
import { newLog } from '../test/devices.ts';
import { git, repository } from '../test/realExecutor.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { commitAtStart } from './commitAtStart.ts';

it('the commit of the folder is read, whatever repository the environment names', () => {
  const [code, other] = [repository(), repository()];
  git(other, 'commit', '--allow-empty', '-q', '-m', 'another');
  vi.stubEnv('GIT_DIR', `${other}/.git`);
  onTestFinished(() => void vi.unstubAllEnvs());
  const log = newLog();
  const commit = commitAtStart(code, log);
  vi.unstubAllEnvs();
  expect(commit).toBe(git(code, 'rev-parse', 'HEAD'));
  expect(commit).not.toBe(git(other, 'rev-parse', 'HEAD'));
  expect(log.warning).not.toHaveBeenCalled();
});

it('a folder without a repository has no version, and the log says so', () => {
  const log = newLog();
  expect(commitAtStart(temporaryFolder(), log)).toBeNull();
  expect(log.warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('The running version of Nightdokk is unknown'));
});
