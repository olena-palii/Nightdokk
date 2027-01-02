import { expect, it, onTestFinished, vi } from 'vitest';
import { catalogRoutes } from '../api/catalog.ts';
import type { Executor, LimitRequest } from '../core/executor.ts';
import { create } from '../core/model.ts';
import type { LimitReading, ProviderPort } from '../core/providers.ts';
import { later } from '../core/time.ts';
import { LimitWindow } from '../core/usage.ts';
import { HOUR, LimitWorld, MINUTE, SECOND } from '../test/limitWorld.ts';
import { pretendProvider } from '../test/pretendProvider.ts';
import { ID } from '../test/samples.ts';
import type { repeat } from './background.ts';
import { LimitReader } from './limitReader.ts';

const repeating = vi.hoisted(() => ({ by: null as typeof repeat | null }));

vi.mock(import('./background.ts'), async (original) => {
  const real = await original();
  return { ...real, repeat: (...given) => (repeating.by ?? real.repeat)(...given) };
});

const asked: ProviderPort = {
  ...pretendProvider,
  limitQuestion: () => ({
    command: ['limits'],
    input_lines: ['?'],
    readAnswer: (line) => (line === 'noise' ? null : (JSON.parse(line) as LimitReading[])),
  }),
};

const GOING = new AbortController().signal;

class Asking extends LimitWorld {
  readonly requests: LimitRequest[] = [];
  readonly signals: (AbortSignal | undefined)[] = [];
  lines: (request: LimitRequest) => string[] = () => ['noise', '[]', 'never read'];
  linesRead = 0;
  isAvailable = true;
  duringQuestion: () => Promise<unknown> = () => Promise.resolve();

  readerOf(...names: string[]): LimitReader {
    return this.readerWith(new Map(names.map((name) => [name, asked])));
  }

  readerWith(providers: ReadonlyMap<string, ProviderPort>): LimitReader {
    const node: Partial<Executor['node']> = {
      isAvailable: () => Promise.resolve(this.isAvailable),
      askLimits: (request, signal) => {
        this.signals.push(signal);
        return this.#answer(request);
      },
    };
    const { clock, log } = this.inner.world;
    return new LimitReader({
      sessions: this.inner.records.sessions,
      limits: this.storedLimits,
      executors: { of: () => ({ node }) as Executor },
      nodeId: ID,
      providers,
      image: 'image',
      clock,
      log,
    });
  }

  get storedLimits() {
    return this.inner.reading.records.limits;
  }

  get windows() {
    return this.storedLimits.listLimits();
  }

  get names(): string[] {
    return this.requests.map(({ provider }) => provider);
  }

  answerWith(...readings: LimitReading[]): void {
    this.lines = () => [JSON.stringify(readings)];
  }

  async look(reader: LimitReader): Promise<void> {
    await reader.tick(GOING);
  }

  async minutesBetweenQuestions(reader: LimitReader): Promise<number[]> {
    const askedAt: number[] = [];
    for (let minute = 0; minute < 91; minute += 1) {
      const before = this.requests.length;
      await this.look(reader);
      if (this.requests.length > before) askedAt.push(minute);
      this.pass(MINUTE);
    }
    return askedAt.slice(1).map((minute, index) => minute - (askedAt[index] ?? 0));
  }

  async *#answer(request: LimitRequest): AsyncGenerator<string> {
    this.requests.push(request);
    await this.duringQuestion();
    for (const line of this.lines(request)) {
      this.linesRead += 1;
      yield line;
    }
  }
}

const inHours = (world: Asking, hours: number) => later(world.inner.world.now, hours * HOUR);

const aRefusal = (world: Asking, fields: Partial<LimitWindow> = {}): LimitWindow =>
  create(LimitWindow, {
    provider: 'claude',
    account_id: 'default',
    window_kind: '5h',
    remaining_pct: 0,
    resets_at: inHours(world, 2),
    source: 'rate_limit_signal',
    updated_at: world.inner.world.now,
    ...fields,
  });

it('the answer of a provider is stored with the time of the question', async () => {
  const world = new Asking();
  const { now } = world.inner.world;
  const resets_at = inHours(world, 3);
  world.answerWith({ window_kind: '5h', remaining_pct: 42, resets_at }, { window_kind: '7d', remaining_pct: 80.5, resets_at: null });
  await world.look(world.readerOf('claude'));
  expect(world.requests).toEqual([
    { provider: 'claude', image: 'image', hosts: ['api.provider.test'], command: ['limits'], input_lines: ['?'] },
  ]);
  const common = { provider: 'claude', account_id: 'default', source: 'provider_telemetry', updated_at: now };
  expect(world.windows).toEqual([
    { ...common, window_kind: '5h', remaining_pct: 42, resets_at },
    { ...common, window_kind: '7d', remaining_pct: 80.5, resets_at: null },
  ]);
});

it('lines without an answer are passed over and nothing is read after the answer', async () => {
  const world = new Asking();
  await world.look(world.readerOf('claude'));
  expect(world.linesRead).toBe(2);
  expect(world.errors).toEqual([]);
});

it('a program that ends without an answer is a failure', async () => {
  const world = new Asking();
  world.lines = () => ['noise'];
  await world.look(world.readerOf('claude'));
  const [[message, error] = []] = world.inner.world.log.error.mock.calls as [string, Error][];
  expect(message).toBe('The usage limits of claude could not be read');
  expect(error?.message).toBe('claude ended without naming its usage limits');
});

it('an idle provider is asked every half hour', async () => {
  const world = new Asking();
  expect(await world.minutesBetweenQuestions(world.readerOf('claude'))).toEqual([30, 30, 30]);
});

it('a clock that was set back does not delay the next question', async () => {
  const world = new Asking();
  const reader = world.readerOf('claude');
  await world.look(reader);
  world.pass(-HOUR);
  await world.look(reader);
  expect(world.requests).toHaveLength(2);
});

it('a provider with a working agent is asked every five minutes', async () => {
  const world = new Asking();
  await world.start();
  const reader = world.readerOf('claude', 'codex');
  for (let minute = 0; minute < 31; minute += 1) {
    await world.look(reader);
    world.pass(MINUTE);
  }
  expect(world.names.filter((name) => name === 'codex')).toHaveLength(7);
  expect(world.names.filter((name) => name === 'claude')).toHaveLength(2);
});

it('a provider is asked again a minute after a window resets', async () => {
  const world = new Asking();
  world.answerWith({ window_kind: '5h', remaining_pct: 0, resets_at: later(world.inner.world.now, 10 * MINUTE) });
  expect((await world.minutesBetweenQuestions(world.readerOf('claude'))).slice(0, 2)).toEqual([11, 30]);
});

it('nothing is asked while podman does not answer', async () => {
  const world = new Asking();
  const reader = world.readerOf('claude');
  world.isAvailable = false;
  await world.look(reader);
  expect(world.requests).toEqual([]);
  world.isAvailable = true;
  await world.look(reader);
  expect(world.requests).toHaveLength(1);
});

it.each(['unknown reset', 'overloaded'])('a refusal without a reset is followed by one question: %s', async (refusal) => {
  const world = new Asking();
  const reader = world.readerOf('codex', 'other');
  await world.look(reader);
  world.requests.length = 0;
  world.pass(10 * SECOND);
  await world.startAndRead(refusal);
  for (let look = 0; look < 3; look += 1) {
    world.pass(10 * SECOND);
    await world.look(reader);
  }
  expect(world.names).toEqual(['codex']);
});

it('an answer that names a window twice is a failure', async () => {
  const world = new Asking();
  world.answerWith({ window_kind: '5h', remaining_pct: 42, resets_at: null });
  await world.look(world.readerOf('claude'));
  const before = world.windows;
  expect(before).toHaveLength(1);
  world.pass(HOUR);
  world.answerWith({ window_kind: '5h', remaining_pct: 10, resets_at: null }, { window_kind: '5h', remaining_pct: 90, resets_at: null });
  await world.look(world.readerOf('claude'));
  expect(world.windows).toEqual(before);
  expect(world.errors).toEqual(['The usage limits of claude could not be read']);
});

it('a window the provider no longer reports is forgotten', async () => {
  const world = new Asking();
  const refusal = aRefusal(world);
  const other = aRefusal(world, { provider: 'codex', source: 'provider_telemetry' });
  const usedUp = aRefusal(world, { window_kind: '7d', source: 'provider_telemetry' });
  for (const window of [refusal, other, usedUp]) world.storedLimits.upsertLimit(window);
  world.pass(MINUTE);
  world.lines = () => {
    throw new Error('no answer');
  };
  await world.look(world.readerOf('claude'));
  expect(world.windows).toEqual([refusal, usedUp, other]);
  world.answerWith();
  await world.look(world.readerOf('claude'));
  expect(world.windows).toEqual([refusal, other]);
});

it('a question that takes long is not asked twice', async () => {
  const world = new Asking();
  const reader = world.readerOf('claude');
  const asking = reader.tick(GOING);
  world.pass(2 * HOUR);
  await reader.tick(GOING);
  await asking;
  expect(world.requests).toHaveLength(1);
  world.pass(HOUR);
  await world.look(reader);
  expect(world.requests).toHaveLength(2);
});

it('a provider that fails neither stops the others nor is asked at once again', async () => {
  const world = new Asking();
  world.lines = ({ provider }) => {
    if (provider === 'claude') throw new Error('no answer');
    return [JSON.stringify([{ window_kind: '5h', remaining_pct: 42, resets_at: null }])];
  };
  const reader = world.readerOf('claude', 'codex');
  await world.look(reader);
  await world.look(reader);
  expect(world.names).toEqual(['claude', 'codex']);
  expect(world.windows.map(({ provider }) => provider)).toEqual(['codex']);
});

it('a refusal during the question is newer than its answer', async () => {
  const world = new Asking();
  const refusal = aRefusal(world, { updated_at: later(world.inner.world.now, SECOND) });
  world.lines = () => {
    world.pass(2 * SECOND);
    world.storedLimits.upsertLimit(refusal);
    return [JSON.stringify([{ window_kind: '5h', remaining_pct: 42, resets_at: null }])];
  };
  await world.look(world.readerOf('claude'));
  expect(world.windows).toEqual([refusal]);
});

it('a provider that cannot report is never asked', async () => {
  const world = new Asking();
  await world.look(world.readerWith(new Map([['codex', pretendProvider]])));
  expect(world.requests).toEqual([]);
});

it('reading the limits asks no provider', async () => {
  const world = new Asking();
  world.answerWith({ window_kind: '5h', remaining_pct: 42, resets_at: null });
  await world.look(world.readerOf('claude'));
  const routes = catalogRoutes({ limits: world.storedLimits } as unknown as Parameters<typeof catalogRoutes>[0]);
  const answer = (await (await routes.request('/api/limits')).json()) as unknown[];
  expect(answer).toMatchObject([{ remaining_pct: 42 }]);
  expect(world.requests).toHaveLength(1);
});

it('the limits are looked at again after a look fails', async () => {
  const world = new Asking();
  const reader = world.readerOf('claude');
  const stop = new AbortController();
  const waits: number[] = [];
  repeating.by = async (milliseconds, _, look) => {
    waits.push(milliseconds);
    await look();
    await look();
  };
  vi.spyOn(reader, 'tick').mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  await reader.run(stop.signal);
  expect(waits).toEqual([10 * SECOND]);
  expect(world.errors).toEqual(['The usage limits could not be read']);
  expect(world.requests).toHaveLength(1);
});

it('a stop ends the question, asks no other provider and is not logged as an error', async () => {
  const world = new Asking();
  const stop = new AbortController();
  world.lines = () => {
    stop.abort();
    throw new Error('aborted');
  };
  const reader = world.readerOf('claude', 'codex');
  await reader.tick(stop.signal);
  expect(world.names).toEqual(['claude']);
  expect(world.signals).toEqual([stop.signal]);
  expect(world.errors).toEqual([]);
});

it('a stop waits for the question that is under way', async () => {
  const world = new Asking();
  const stop = new AbortController();
  const answered = Promise.withResolvers<undefined>();
  const asking = Promise.withResolvers<undefined>();
  const reader = world.readerOf('claude');
  repeating.by = (_milliseconds, _stopped, look) => look().then(() => undefined);
  world.duringQuestion = () => {
    asking.resolve(undefined);
    return answered.promise;
  };
  const ended = vi.fn();
  const running = reader.run(stop.signal).then(ended);
  await asking.promise;
  stop.abort();
  await new Promise((resolve) => setImmediate(resolve));
  expect(ended).not.toHaveBeenCalled();
  answered.resolve(undefined);
  await running;
});

it('a stop waits 10 seconds for a question that does not end', async () => {
  const world = new Asking();
  const stop = new AbortController();
  const asking = Promise.withResolvers<undefined>();
  world.duringQuestion = () => {
    asking.resolve(undefined);
    return new Promise(() => undefined);
  };
  repeating.by = (_milliseconds, _stopped, look) => look().then(() => undefined);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const ended = vi.fn();
  const running = world.readerOf('claude').run(stop.signal).then(ended);
  await asking.promise;
  stop.abort();
  await vi.advanceTimersByTimeAsync(10 * SECOND - 1);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await running;
});
