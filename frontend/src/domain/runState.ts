import type { Run } from './types';

export function canCancelRun(run: Run): boolean {
  const { state } = run.status;
  return state !== 'completed' && state !== 'failed' && state !== 'cancelled';
}
