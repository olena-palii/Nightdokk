import type { Run } from './types';

export function isBeforeWork(run: Run): boolean {
  return run.status.state === 'queued' || run.planning !== undefined;
}

export function canCancelRun(run: Run): boolean {
  const { state } = run.status;
  return !run.archived && state !== 'completed' && state !== 'failed' && state !== 'cancelled';
}
