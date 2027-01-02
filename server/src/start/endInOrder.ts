import { performance } from 'node:perf_hooks';
import { endsWithin } from '../app/background.ts';
import type { StartGate } from '../app/starting.ts';
import type { Log } from '../core/log.ts';

const EXECUTOR_GRACE_MS = 5000;

export interface ServerEnds {
  readonly deadline: number;
  readonly starts: Pick<StartGate, 'allStartsEnded'>;
  readonly jobs: Promise<unknown>;
  readonly log: Log;
  endRequests(waitMs: number): Promise<void>;
  closeDatabase(): void;
  endExecutor(): Promise<void>;
}

export async function endInOrder(ends: ServerEnds, executorGraceMs = EXECUTOR_GRACE_MS): Promise<boolean> {
  const { starts, jobs, log } = ends;
  const left = (): number => Math.max(0, ends.deadline - performance.now());
  await ends.endRequests(left());
  if (!(await endsWithin(jobs, left()))) {
    log.warning('Background work was still running when the stop deadline passed');
    return false;
  }
  if (!(await starts.allStartsEnded())) {
    log.warning('Sessions were still being prepared or stopped when the stop deadline passed');
    return false;
  }
  ends.closeDatabase();
  return endsWithin(ends.endExecutor(), left() + executorGraceMs);
}
