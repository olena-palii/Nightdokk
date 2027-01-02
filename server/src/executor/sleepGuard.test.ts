import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import process from 'node:process';
import { beforeEach, expect, it, vi } from 'vitest';
import { newLog } from '../test/devices.ts';
import { SleepGuard } from './sleepGuard.ts';

vi.mock(import('node:child_process'), { spy: true });

let nextPid: number | undefined = 41;

class PretendProcess extends EventEmitter {
  exitCode: number | null = null;
  signalCode: string | null = null;
  readonly pid = nextPid;
  readonly unref = vi.fn();
  readonly kill = vi.fn(() => {
    this.signalCode = 'SIGKILL';
  });

  get isAlive(): boolean {
    return this.exitCode === null && this.signalCode === null;
  }
}

let started: PretendProcess[] = [];

beforeEach(() => {
  started = [];
  nextPid = 41;
  vi.mocked(spawn)
    .mockReset()
    .mockImplementation(() => {
      started.push(new PretendProcess());
      return started.at(-1) as unknown as ChildProcess;
    });
});

const STEPS = ['work', 'idle', 'dies'] as const;
const ORDERS = STEPS.flatMap((a) => STEPS.flatMap((b) => STEPS.flatMap((c) => STEPS.map((d) => [a, b, c, d] as const))));

const runningAfter = (guard: SleepGuard, step: (typeof STEPS)[number]): number => {
  if (step === 'dies') for (const each of started) each.exitCode ??= 0;
  else guard.hold(step === 'work');
  return started.filter(({ isAlive }) => isAlive).length;
};

it.each(ORDERS)('one caffeinate runs exactly while it is needed: %s, %s, %s, %s', (...steps) => {
  const guard = new SleepGuard('darwin', newLog());
  for (const step of steps) expect(runningAfter(guard, step)).toBe(step === 'work' ? 1 : 0);
  const expected = ['/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: ['ignore', 'inherit', 'inherit'] }];
  for (const call of vi.mocked(spawn).mock.calls) expect(call).toEqual(expected);
  for (const { unref } of started) expect(unref).toHaveBeenCalledOnce();
});

it('work that goes on keeps the same caffeinate', () => {
  const guard = new SleepGuard('darwin', newLog());
  for (let look = 0; look < 3; look += 1) guard.hold(true);
  expect(started).toHaveLength(1);
});

it('nothing runs on another system', () => {
  new SleepGuard('linux', newLog()).hold(true);
  expect(started).toEqual([]);
});

const MESSAGE = 'The computer may fall asleep while agents work';

it('a missing caffeinate is logged once and tried again', () => {
  const log = newLog();
  const guard = new SleepGuard('darwin', log);
  const missing = new Error('spawn /usr/bin/caffeinate ENOENT');
  const fail = () => {
    nextPid = undefined;
    guard.hold(true);
    nextPid = 41;
    started.at(-1)?.emit('error', missing);
  };
  fail();
  fail();
  fail();
  expect(started).toHaveLength(3);
  expect(log.error.mock.calls).toEqual([[MESSAGE, missing]]);

  guard.hold(true);
  started.at(-1)?.emit('spawn');
  guard.hold(false);
  fail();
  expect(log.error).toHaveBeenCalledTimes(2);
});

it('a release before a failed start is known kills nothing, because the signal would reach the server itself', () => {
  const log = newLog();
  const guard = new SleepGuard('darwin', log);
  nextPid = undefined;
  guard.hold(true);
  guard.hold(false);
  expect(started[0]?.kill).not.toHaveBeenCalled();
  started[0]?.emit('error', new Error('spawn ENOENT'));
  expect(log.error).toHaveBeenCalledOnce();
});

it('a start that throws is logged and tried again', () => {
  const log = newLog();
  const guard = new SleepGuard('darwin', log);
  const refused = new Error('spawn EBADF');
  vi.mocked(spawn).mockImplementationOnce(() => {
    throw refused;
  });
  guard.hold(true);
  expect(log.error.mock.calls).toEqual([[MESSAGE, refused]]);
  guard.hold(true);
  expect(started).toHaveLength(1);
});
