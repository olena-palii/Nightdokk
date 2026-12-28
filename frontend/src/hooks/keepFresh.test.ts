import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepFresh } from './keepFresh';

interface Request {
  saw: number;
  signal: AbortSignal;
  answer: () => void;
  refuse: () => void;
}

function inMemoryBackend(options: { everyMs?: number | null; isFinal?: (version: number) => boolean } = {}) {
  const server = { version: 1 };
  const waiting: Request[] = [];
  const screen = { shown: 0, problem: '' };
  const count = { reads: 0 };
  const read = (signal: AbortSignal) =>
    new Promise<number>((resolve, reject) => {
      const saw = server.version;
      count.reads += 1;
      waiting.push({ saw, signal, answer: () => resolve(saw), refuse: () => reject(new Error('refused')) });
    });
  const fresh = keepFresh({
    read,
    everyMs: 5_000,
    ...options,
    onData: (version) => Object.assign(screen, { shown: version, problem: '' }),
    onProblem: (problem) => Object.assign(screen, { problem: (problem as Error).message }),
  });
  const write = () => {
    server.version += 1;
    screen.shown = server.version;
    fresh.readAgain();
  };
  const settle = async (request: Request | undefined, how: 'answer' | 'refuse') => {
    if (request === undefined) return;
    waiting.splice(waiting.indexOf(request), 1);
    request[how]();
    await vi.advanceTimersByTimeAsync(0);
  };
  return { server, waiting, screen, count, fresh, write, settle };
}

type World = ReturnType<typeof inMemoryBackend>;

const EVENTS: Record<string, (world: World) => unknown> = {
  'the oldest request is answered': ({ settle, waiting }) => settle(waiting[0], 'answer'),
  'the newest request is answered': ({ settle, waiting }) => settle(waiting.at(-1), 'answer'),
  'the oldest request is refused': ({ settle, waiting }) => settle(waiting[0], 'refuse'),
  'you change something': ({ write }) => write(),
  'an agent changes something': ({ server }) => (server.version += 1),
  'four seconds pass': () => vi.advanceTimersByTimeAsync(4_000),
};

function everyOrder(length: number): string[][] {
  if (length === 0) return [[]];
  return everyOrder(length - 1).flatMap((order) => Object.keys(EVENTS).map((event) => [...order, event]));
}

async function problemIn(world: World, order: readonly string[]) {
  let newest = 0;
  for (const event of order) {
    await EVENTS[event]?.(world);
    if (world.screen.shown < newest) return 'Older data came back';
    if (world.waiting.filter(({ signal }) => !signal.aborted).length > 1) return 'Two requests at once';
    newest = world.screen.shown;
  }
  return undefined;
}

async function problemInRecovery({ waiting, settle, screen, server }: World) {
  await vi.advanceTimersByTimeAsync(8_000);
  while (waiting.length > 0) await settle(waiting[0], 'answer');
  return screen.shown === server.version && screen.problem === '' ? undefined : 'Did not recover';
}

async function problemAfterStop({ fresh, count }: World) {
  fresh.stop();
  if (vi.getTimerCount() > 0) return 'A timer is left';
  const { reads } = count;
  fresh.readAgain();
  await vi.advanceTimersByTimeAsync(20_000);
  return count.reads === reads ? undefined : 'Still reads';
}

describe('keepFresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('never goes back to older data, asks once at a time and recovers, in every order of four events', async () => {
    const orders = everyOrder(4);
    expect(orders).toHaveLength(1_296);
    for (const order of orders) {
      const world = inMemoryBackend();
      const problem = (await problemIn(world, order)) ?? (await problemInRecovery(world)) ?? (await problemAfterStop(world));
      if (problem !== undefined) expect.fail(`${problem} after: ${order.join(', ')}`);
    }
  });

  it('asks again five seconds after the last question, also after a refusal', async () => {
    const { settle, waiting, count, screen } = inMemoryBackend();
    await settle(waiting[0], 'refuse');
    expect(screen.problem).toBe('refused');
    await vi.advanceTimersByTimeAsync(4_999);
    expect(count.reads).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(count.reads).toBe(2);
  });

  it('asks again at once when an answer took longer than five seconds', async () => {
    const { settle, waiting, count } = inMemoryBackend();
    await vi.advanceTimersByTimeAsync(7_000);
    expect(count.reads).toBe(1);
    await settle(waiting[0], 'answer');
    expect(count.reads).toBe(2);
  });

  it('gives up on an answer after eight seconds, says so and asks again', async () => {
    const { settle, waiting, count, screen } = inMemoryBackend();
    const [unanswered] = waiting;
    await vi.advanceTimersByTimeAsync(7_999);
    expect(screen.problem).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    expect(screen.problem).toBe('Nightdokk does not answer');
    expect(unanswered?.signal.aborted).toBe(true);
    expect(count.reads).toBe(2);
    await settle(waiting.at(-1), 'answer');
    expect(screen).toEqual({ shown: 1, problem: '' });
  });

  it('stops asking after a final answer, until you change something', async () => {
    const { settle, waiting, count, write, screen } = inMemoryBackend({ isFinal: (version) => version === 1 });
    await vi.advanceTimersByTimeAsync(7_000);
    await settle(waiting[0], 'answer');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(count.reads).toBe(1);
    write();
    await settle(waiting[0], 'answer');
    expect(screen.shown).toBe(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(count.reads).toBe(3);
  });

  it('does not repeat a read without an interval, and still gives up on it', async () => {
    const { settle, waiting, count, screen, fresh } = inMemoryBackend({ everyMs: null });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(screen.problem).toBe('Nightdokk does not answer');
    expect(count.reads).toBe(1);
    fresh.readAgain();
    await settle(waiting.at(-1), 'answer');
    expect(screen).toEqual({ shown: 1, problem: '' });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(count.reads).toBe(2);
  });

  it.each<[string, (world: World) => unknown, boolean]>([
    ['the newest read is answered', ({ settle, waiting }) => settle(waiting.at(-1), 'answer'), true],
    ['the newest read is refused', ({ settle, waiting }) => settle(waiting.at(-1), 'refuse'), true],
    ['the newest read has no answer in time', () => vi.advanceTimersByTimeAsync(8_000), true],
    ['reading stops', ({ fresh }) => fresh.stop(), true],
    ['only a dropped read is answered', ({ settle, waiting }) => settle(waiting[0], 'answer'), false],
  ])('waiting for the next answer: %s', async (_, happens, ends) => {
    const world = inMemoryBackend();
    world.fresh.readAgain();
    const ended = vi.fn();
    void world.fresh.nextAnswer().then(ended);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).not.toHaveBeenCalled();
    await happens(world);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledTimes(ends ? 1 : 0);
  });

  it('shows nothing that arrives after a stop', async () => {
    const { settle, waiting, screen, fresh } = inMemoryBackend();
    const [unanswered] = waiting;
    fresh.stop();
    expect(unanswered?.signal.aborted).toBe(true);
    await settle(unanswered, 'answer');
    expect(screen).toEqual({ shown: 0, problem: '' });
  });
});
