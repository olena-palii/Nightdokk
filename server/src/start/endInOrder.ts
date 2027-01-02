import { performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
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

export async function endsWithin(work: Promise<unknown>, milliseconds: number): Promise<boolean> {
  const waiting = new AbortController();
  const limit = wait(Math.max(0, milliseconds), false, { signal: waiting.signal }).catch(() => false);
  try {
    return await Promise.race([work.then(() => true), limit]);
  } finally {
    waiting.abort();
  }
}

export async function endInOrder(ends: ServerEnds, executorGraceMs = EXECUTOR_GRACE_MS): Promise<boolean> {
  const { starts, jobs, log } = ends;
  const left = (): number => Math.max(0, ends.deadline - performance.now());
  await ends.endRequests(left());
  if (!(await starts.allStartsEnded())) {
    log.warning('Sessions were still being prepared when the stop deadline passed');
    return false;
  }
  if (!(await endsWithin(jobs, left()))) {
    log.warning('Background work was still running when the stop deadline passed');
    return false;
  }
  ends.closeDatabase();
  return endsWithin(ends.endExecutor(), left() + executorGraceMs);
}
