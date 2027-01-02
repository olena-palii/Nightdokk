import { expect, it } from 'vitest';
import { ExecutorFailedError, ExpectedError } from '../core/errors.ts';
import { ExecutorError } from './executorError.ts';
import { inOwnErrors } from './ownErrors.ts';

const GONE = 'Podman is not responding';

const CLASSES: Record<ExecutorError['kind'], [name: string, message: string]> = {
  node_timeout: ['NodeTimeoutError', 'Podman did not finish in time'],
  node_unavailable: ['NodeUnavailableError', GONE],
  not_ready: ['NodeUnavailableError', GONE],
  no_such_container: ['NoSuchContainerError', 'the reason'],
  no_such_artifact: ['NoSuchArtifactError', 'the reason'],
  branch_moved: ['BranchMovedError', 'the reason'],
  vcs: ['VcsError', 'the reason'],
  remote: ['RemoteError', 'the reason'],
  disk_full: ['DiskFullError', 'the reason'],
  invalid_request: ['ExecutorFailedError', 'the reason'],
  not_supported: ['ExecutorFailedError', 'the reason'],
  failed: ['ExecutorFailedError', 'the reason'],
};

it.each(Object.entries(CLASSES))('turns the kind %s into an error of the server', (kind, [name, message]) => {
  const problem = kind === 'remote' ? 'signed_out' : null;
  const cause = new ExecutorError({ kind: kind as ExecutorError['kind'], message: 'the reason', problem });
  const error = inOwnErrors(cause, 'git.push');
  expect(error).toBeInstanceOf(ExpectedError);
  expect(error).toMatchObject({ name, message, cause, ...(problem === null ? {} : { problem }) });
});

it.each(['secrets.find_in_branch', 'secrets.find_in_texts'] as const)(
  'keeps the reason why the search for secrets is not ready: %s',
  (method) => {
    const cause = new ExecutorError({ kind: 'not_ready', message: 'the reason', problem: null });
    const error = inOwnErrors(cause, method);
    expect(error).toBeInstanceOf(ExecutorFailedError);
    expect(error).toMatchObject({ name: 'SearchNotReadyError', message: 'the reason', cause });
  },
);

it('leaves every other error as it is, such as the reason of a stop', () => {
  const reason = new Error('stopped');
  expect(inOwnErrors(reason, 'git.push')).toBe(reason);
});
