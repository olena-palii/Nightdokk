import {
  BranchMovedError,
  DiskFullError,
  ExecutorFailedError,
  NodeTimeoutError,
  NodeUnavailableError,
  NoSuchArtifactError,
  SearchNotReadyError,
  VcsError,
} from '../core/errors.ts';
import { NoSuchContainerError } from '../core/executor.ts';
import { RemoteError } from '../core/pullRequests.ts';
import { ExecutorError } from './executorError.ts';

type Kind = ExecutorError['kind'];

const WITH_THEIR_MESSAGE: Partial<Record<Kind, new (message: string, options: ErrorOptions) => Error>> = {
  no_such_container: NoSuchContainerError,
  no_such_artifact: NoSuchArtifactError,
  branch_moved: BranchMovedError,
  vcs: VcsError,
  disk_full: DiskFullError,
};

export function inOwnErrors(error: unknown, method: string): unknown {
  if (!(error instanceof ExecutorError)) return error;
  const { kind, message, problem } = error;
  const options = { cause: error };
  if (kind === 'node_timeout') return new NodeTimeoutError(options);
  if (kind === 'not_ready' && method.startsWith('secrets.')) return new SearchNotReadyError(message, options);
  if (kind === 'node_unavailable' || kind === 'not_ready') return new NodeUnavailableError(options);
  if (kind === 'remote' && problem !== null) return new RemoteError(problem, message, options);
  return new (WITH_THEIR_MESSAGE[kind] ?? ExecutorFailedError)(message, options);
}
