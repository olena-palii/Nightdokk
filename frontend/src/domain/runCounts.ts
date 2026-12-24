import { hasWorktree, isOwnRun, isWorkingRun, needsAttention } from './format';
import { isFinishedRun } from './groupComparison';
import type { Run } from './types';

export function workingRuns(runs: readonly Run[]): Run[] {
  return runs.filter(isWorkingRun);
}

export function isListedRun(run: Run): boolean {
  return isOwnRun(run) && run.category !== 'manager';
}

export interface RunCounts {
  listed: number;
  working: number;
  running: number;
  finished: number;
  sessions: number;
  needYou: number;
}

export function runCounts(runs: readonly Run[]): RunCounts {
  const working = workingRuns(runs);
  return {
    listed: runs.filter(isListedRun).length,
    working: working.length,
    running: working.filter((run) => run.status.state === 'running').length,
    finished: working.filter(isFinishedRun).length,
    sessions: runs.filter(hasWorktree).length,
    needYou: working.filter(needsAttention).length,
  };
}
