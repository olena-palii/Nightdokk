import { setTimeout as wait } from 'node:timers/promises';
import { StoppingError } from '../core/errors.ts';
import { inNewContext } from '../core/lock.ts';
import type { Log } from '../core/log.ts';

const LAST_WORK_MS = 10_000;

export interface BackgroundJob {
  run(stopped: AbortSignal): Promise<void>;
}

export type Spawn = (work: () => Promise<void>, failure: string) => void;

export async function guarded(log: Log, work: () => void | Promise<void>, failure: string): Promise<boolean> {
  try {
    await work();
  } catch (error) {
    if (error instanceof StoppingError) log.info(`Skipped because Nightdokk is stopping: ${failure}`);
    else log.error(failure, error);
    return false;
  }
  return true;
}

export const spawnWith =
  (log: Log): Spawn =>
  (work, failure) =>
    void inNewContext(() => Promise.resolve().then(() => guarded(log, work, failure)));

export async function endsWithin(work: Promise<unknown>, milliseconds: number): Promise<boolean> {
  const { promise: limit, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => resolve(false), Math.max(0, milliseconds));
  try {
    return await Promise.race([work.then(() => true), limit]);
  } finally {
    clearTimeout(timer);
  }
}

export async function endsSoonAfter(stopped: AbortSignal, work: Promise<unknown>): Promise<void> {
  const ended = new AbortController();
  const asked = new Promise<void>((resolve) => stopped.addEventListener('abort', () => resolve(), { once: true, signal: ended.signal }));
  try {
    if (!stopped.aborted) await Promise.race([work, asked]);
  } finally {
    ended.abort();
  }
  if (stopped.aborted) await endsWithin(work, LAST_WORK_MS);
}

export async function repeat(milliseconds: number, stopped: AbortSignal, look: () => Promise<unknown>): Promise<void> {
  for (;;) {
    try {
      await wait(milliseconds, undefined, { signal: stopped });
    } catch {
      return;
    }
    await look();
  }
}
