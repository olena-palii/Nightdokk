import { performance } from 'node:perf_hooks';
import { endsWithin } from '../app/background.ts';
import type { StartGate } from '../app/starting.ts';
import type { Log } from '../core/log.ts';

const GRACE = { executorMs: 5000, remoteAccessMs: 2000 };

export interface ServerEnds {
  readonly deadline: number;
  readonly starts: Pick<StartGate, 'allStartsEnded'>;
  readonly jobs: Promise<unknown>;
  readonly log: Log;
  endRequests(waitMs: number): Promise<void>;
  endRemoteAccess(waitMs: number): Promise<unknown>;
  allAnswered(): Promise<void>;
  closeDatabase(): void;
  endExecutor(): Promise<void>;
}

export async function endInOrder(ends: ServerEnds, grace = GRACE): Promise<boolean> {
  const { starts, jobs, log } = ends;
  const left = (): number => Math.max(0, ends.deadline - performance.now());
  await ends.endRequests(left());
  if (!(await endsWithin(ends.endRemoteAccess(left()), left() + grace.remoteAccessMs))) {
    log.warning('Remote access was still being closed when the stop deadline passed');
    return false;
  }
  await endsWithin(ends.allAnswered(), left());
  if (!(await endsWithin(jobs, left()))) {
    log.warning('Background work was still running when the stop deadline passed');
    return false;
  }
  if (!(await starts.allStartsEnded())) {
    log.warning('Sessions were still being prepared or stopped when the stop deadline passed');
    return false;
  }
  ends.closeDatabase();
  return endsWithin(ends.endExecutor(), left() + grace.executorMs);
}
