import { expect, it, vi } from 'vitest';
import { later, type Time } from '../core/time.ts';
import { pretendProvider } from '../test/pretendProvider.ts';
import { NOW } from '../test/samples.ts';
import { ConnectionWatch } from './connectionWatch.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

class Watched {
  passed = 0;
  asleep = 0;
  isUp = true;
  error: Error | null = null;
  readonly asked: string[] = [];
  readonly jobs: (() => Promise<void>)[] = [];
  readonly log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  readonly watch = new ConnectionWatch({
    connection: {
      reaches: (host) => {
        this.asked.push(host);
        return this.error === null ? Promise.resolve(this.isUp) : Promise.reject(this.error);
      },
    },
    providers: new Map([
      ['codex', pretendProvider],
      ['claude', pretendProvider],
    ]),
    clock: { now: () => this.now, awakeSeconds: () => (this.passed - this.asleep) / SECOND },
    spawn: (work) => void this.jobs.push(work),
    log: this.log,
  });

  get now(): Time {
    return later(NOW, this.passed);
  }

  get holds(): boolean {
    return this.watch.holds('codex');
  }

  sleep(seconds: number): void {
    this.passed += seconds * SECOND;
    this.asleep += seconds * SECOND;
  }

  async answer(): Promise<void> {
    for (const job of this.jobs.splice(0)) await job();
  }

  async passTime(seconds: number): Promise<void> {
    for (let second = 0; second < seconds; second += 1) {
      this.passed += SECOND;
      this.watch.check(['codex']);
      await this.answer();
    }
  }
}

async function watchedFor(seconds: number): Promise<Watched> {
  const watched = new Watched();
  await watched.passTime(seconds);
  return watched;
}

it('the connection holds after one minute of good checks', async () => {
  const watched = await watchedFor(60);
  expect(watched.holds).toBe(false);
  await watched.passTime(1);
  expect(watched.holds).toBe(true);
  expect(watched.watch.holds('claude')).toBe(false);
});

it('the checks themselves have to cover the minute', async () => {
  const watched = await watchedFor(60);
  watched.passed += 5 * SECOND;
  expect(watched.holds).toBe(false);
});

it('a check without an answer yet holds nothing', async () => {
  const watched = await watchedFor(90);
  watched.passed += 10 * SECOND;
  watched.isUp = false;
  expect(watched.holds).toBe(true);
  watched.watch.check(['codex']);
  expect(await watched.watch.checkNow('codex')).toBe(false);
  expect(watched.holds).toBe(false);
  await watched.answer();
  expect(watched.holds).toBe(false);
});

it('a check right now does not wait for the next one', async () => {
  const watched = await watchedFor(90);
  watched.isUp = false;
  expect(await watched.watch.checkNow('codex')).toBe(true);
  expect(watched.holds).toBe(false);
  expect(watched.watch.brokeSince('codex', later(watched.now, -SECOND))).toBe(true);
});

it('a failed check starts the minute again', async () => {
  const watched = await watchedFor(90);
  watched.isUp = false;
  await watched.passTime(10);
  expect(watched.holds).toBe(false);
  watched.isUp = true;
  await watched.passTime(60);
  expect(watched.holds).toBe(false);
  await watched.passTime(10);
  expect(watched.holds).toBe(true);
});

it('a sleep starts the minute again', async () => {
  const watched = await watchedFor(90);
  expect(watched.holds).toBe(true);
  const slept = watched.now;
  watched.passed += 20 * MINUTE;
  expect(watched.holds).toBe(false);
  await watched.passTime(59);
  expect(watched.holds).toBe(false);
  expect(watched.watch.brokeSince('codex', slept)).toBe(true);
  expect(watched.watch.brokeSince('codex', watched.now)).toBe(false);
  await watched.passTime(10);
  expect(watched.holds).toBe(true);
});

const SLEEPS = [2, 5, 15, 40, 59, 3600].flatMap((seconds) => [0, 9].map((since) => [seconds, since] as const));

it.each(SLEEPS)('a sleep of any length starts the minute again: %i seconds, %i after the check', async (seconds, since) => {
  const watched = await watchedFor(91 + since);
  const lastOutput = watched.now;
  expect(watched.holds).toBe(true);
  watched.sleep(seconds);
  expect(watched.holds).toBe(false);
  await watched.passTime(59);
  expect(watched.holds).toBe(false);
  expect(watched.watch.brokeSince('codex', lastOutput)).toBe(true);
  await watched.passTime(12);
  expect(watched.holds).toBe(true);
});

it('checks that were missed start the minute again', async () => {
  const watched = await watchedFor(91);
  watched.passed += 24 * SECOND;
  expect(watched.holds).toBe(true);
  watched.passed += 6 * SECOND;
  expect(watched.holds).toBe(false);
  await watched.passTime(59);
  expect(watched.holds).toBe(false);
});

const FIRST_CHECKS = [2, 15, 24, 40].flatMap((seconds) => [0, 3600].map((idle) => [seconds, idle] as const));

it.each(FIRST_CHECKS)(
  'a sleep between the start of an agent and the first check is a break: %i seconds, idle for %i',
  async (seconds, idle) => {
    const watched = await watchedFor(idle === 0 ? 0 : 91);
    watched.passed += idle * SECOND;
    watched.watch.noteStart('codex');
    const lastOutput = watched.now;
    watched.sleep(seconds);
    await watched.passTime(91);
    expect(watched.watch.brokeSince('codex', lastOutput)).toBe(true);
  },
);

it.each([0, 3600])('a first check right after the start is no break: idle for %i', async (idle) => {
  const watched = await watchedFor(idle === 0 ? 0 : 91);
  watched.passed += idle * SECOND;
  watched.watch.noteStart('codex');
  const lastOutput = watched.now;
  expect(watched.holds).toBe(false);
  await watched.passTime(91);
  expect(watched.watch.brokeSince('codex', lastOutput)).toBe(false);
  expect(watched.holds).toBe(true);
});

it('a start hides no break from an agent that already runs', async () => {
  const watched = await watchedFor(91);
  const lastOutput = watched.now;
  watched.sleep(15);
  watched.watch.noteStart('codex');
  await watched.passTime(91);
  expect(watched.watch.brokeSince('codex', lastOutput)).toBe(true);
});

it('a start between two checks keeps the minute', async () => {
  const watched = await watchedFor(91);
  watched.watch.noteStart('codex');
  expect(watched.holds).toBe(true);
});

it('slow answers do not start the minute again', async () => {
  const watched = new Watched();
  for (let second = 1; second <= 80; second += 1) {
    watched.passed += SECOND;
    watched.watch.check(['codex']);
    if (second % 11 === 10) await watched.answer();
  }
  await watched.answer();
  expect(watched.holds).toBe(true);
});

it('a sleep during a check starts the minute again', async () => {
  const watched = await watchedFor(90);
  watched.passed += 10 * SECOND;
  watched.watch.check(['codex']);
  expect(watched.jobs).toHaveLength(1);
  watched.passed += 20 * MINUTE;
  await watched.answer();
  expect(watched.holds).toBe(false);
});

it('a break is known only after its time', async () => {
  const watched = await watchedFor(90);
  const moment = later(NOW, 30 * SECOND);
  expect(watched.watch.brokeSince('codex', moment)).toBe(false);
  watched.isUp = false;
  await watched.passTime(10);
  expect(watched.watch.brokeSince('codex', moment)).toBe(true);
  expect(watched.watch.brokeSince('claude', moment)).toBe(false);
});

it('one check at a time runs every ten seconds', async () => {
  const watched = new Watched();
  for (let second = 0; second < 30; second += 1) {
    watched.watch.check(['codex', 'unknown']);
    watched.passed += SECOND;
  }
  expect(watched.jobs).toHaveLength(1);
  await watched.answer();
  await watched.passTime(20);
  expect(watched.asked).toEqual(['api.provider.test', 'api.provider.test', 'api.provider.test']);
});

it('the providers are checked in the order of their names', async () => {
  const watched = new Watched();
  watched.error = new Error('no certificates');
  watched.watch.check(['codex', 'claude', 'codex']);
  await watched.answer();
  expect(watched.log.error.mock.calls.map(([message]) => message as string)).toEqual([
    'The check of the connection of claude failed',
    'The check of the connection of codex failed',
  ]);
});

it('a clock that was set back does not delay the next check', async () => {
  const watched = await watchedFor(1);
  watched.passed -= MINUTE;
  watched.watch.check(['codex']);
  expect(watched.jobs).toHaveLength(1);
});

it('a check that breaks counts as a break', async () => {
  const watched = await watchedFor(90);
  watched.error = new Error('no certificates');
  await watched.passTime(10);
  expect(watched.holds).toBe(false);
  expect(watched.log.error).toHaveBeenCalledWith('The check of the connection of codex failed', watched.error);
  watched.error = null;
  await watched.passTime(80);
  expect(watched.holds).toBe(true);
});

it('a check right now of an unknown provider finds no connection', async () => {
  const watched = new Watched();
  expect(await watched.watch.checkNow('unknown')).toBe(true);
  expect(watched.watch.holds('unknown')).toBe(false);
  expect(watched.asked).toEqual([]);
});
