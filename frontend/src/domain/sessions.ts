import { hasWorktree, runSource, type RunSourceFilter } from './format';
import type { SessionTab } from './route';
import type { Run } from './types';

export type SessionKind = Exclude<RunSourceFilter, 'manager'>;

export function sessionKind(run: Run): SessionKind | null {
  const source = runSource(run);
  return source === 'manager' ? null : source;
}

export function sessionTab(run: Run): SessionTab | null {
  if (run.worktreeRemoved) return run.status.state === 'queued' ? null : 'archived';
  return hasWorktree(run) || run.kind === 'job' ? 'active' : null;
}
