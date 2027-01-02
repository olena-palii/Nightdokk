import { expect, it, vi } from 'vitest';
import { SessionState } from '../core/stateMachine.ts';
import { SqliteSessionRepository } from '../database/sessions.ts';
import { aSession, ID, NOW } from '../test/samples.ts';
import { storedSession } from '../test/storedSession.ts';
import { KeepAwake } from './keepAwake.ts';

const wait = vi.hoisted(() => vi.fn<(milliseconds: number) => Promise<void>>());
vi.mock('node:timers/promises', () => ({ setTimeout: wait }));

const WORKS: readonly SessionState[] = ['queued', 'provisioning', 'running'];

function awakeWorld() {
  const { database } = storedSession();
  const sessions = new SqliteSessionRepository(database);
  const isDown = vi.fn<(nodeId: string) => boolean>(() => false);
  const held: boolean[] = [];
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const job = new KeepAwake({ sessions, states: { isDown }, nodeId: ID, hold: (isAwake) => void held.push(isAwake), log });
  return { database, sessions, isDown, held, log, job };
}

it.each(SessionState.options)('the computer stays awake only for a session that works: %s', (state) => {
  const { sessions, held, job } = awakeWorld();
  sessions.updateSession(aSession({ state, paused_limit: state === 'paused_limit' ? { resume_at: NOW } : null }));
  job.tick();
  expect(held).toEqual([WORKS.includes(state)]);
});

it('the computer may sleep while podman does not answer', () => {
  const { isDown, held, job } = awakeWorld();
  isDown.mockReturnValue(true);
  job.tick();
  expect(held).toEqual([false]);
  expect(isDown).toHaveBeenCalledExactlyOnceWith(ID);
});

it('one snapshot of the database decides', () => {
  const { database, job } = awakeWorld();
  const reads = [vi.spyOn(database, 'get'), vi.spyOn(database, 'all')];
  job.tick();
  expect(reads.flatMap(({ mock }) => mock.calls)).toHaveLength(1);
});

it('it looks every second and lets go when it stops', async () => {
  const { sessions, held, log, job } = awakeWorld();
  const locked = new Error('database is locked');
  vi.spyOn(sessions, 'hasWorkingSession').mockImplementationOnce(() => {
    throw locked;
  });
  const stop = new AbortController();
  wait.mockImplementation(() => {
    if (wait.mock.calls.length <= 3) return Promise.resolve();
    stop.abort();
    return Promise.reject(new Error('aborted'));
  });
  await job.run(stop.signal);
  expect(held).toEqual([true, true, false]);
  expect(wait.mock.calls).toEqual(Array.from({ length: 4 }, () => [1000, undefined, { signal: stop.signal }]));
  expect(log.error.mock.calls).toEqual([['The computer could not be kept awake', locked]]);
});
