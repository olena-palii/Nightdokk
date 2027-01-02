import { expect, it } from 'vitest';
import { ExpectedError, NodeUnavailableError } from '../core/errors.ts';
import { everyOrder, type Play } from '../test/orders.ts';
import { ReadingWorld } from '../test/readingWorld.ts';
import { type SessionWorld, worldsOf } from '../test/sessionWorld.ts';
import type { OpenLog } from './outputLimits.ts';
import { stoppedBy, whileRunning } from './stops.ts';

class PretendLog implements OpenLog {
  readonly lines: string[] = [];
  linesWhenCompressed: number | null = null;
  readonly #pause: (label: string) => Promise<unknown>;
  #isBusy = false;

  constructor(pause: (label: string) => Promise<unknown>) {
    this.#pause = pause;
  }

  open(): Promise<void> {
    return this.alone('open the log', () => undefined);
  }

  size(): Promise<number> {
    return Promise.resolve(this.lines.join('').length);
  }

  growsBy(raw: Uint8Array): Promise<number> {
    return Promise.resolve(raw.length);
  }

  save(raw: Uint8Array): Promise<number> {
    return this.alone('write a line', () => this.lines.push(Buffer.from(raw).toString()));
  }

  compress(): Promise<void> {
    return this.alone('compress the log', () => {
      this.linesWhenCompressed = this.lines.length;
    });
  }

  async alone<T>(label: string, work: () => T): Promise<T> {
    expect(this.#isBusy, 'two use the log at once').toBe(false);
    this.#isBusy = true;
    await this.#pause(label);
    this.#isBusy = false;
    return work();
  }
}

const ACTS = {
  cancel: ({ world }) => world.cancel(),
  archive: async (reading, log) => {
    const { stops } = reading.world;
    stops.acceptArchive(reading.session.id);
    await stops.carryOut(reading.session.id);
    await reading.logTurns.hold(reading.session.id, () => log.compress());
  },
  stall: ({ world }) =>
    world.stops.end(
      world.session.id,
      stoppedBy('stalled'),
      whileRunning(({ open_tool_calls }) => open_tool_calls === 0),
    ),
  'next container': ({ session, world }) => (session.state === 'waiting_input' ? world.launch({}, session) : Promise.resolve()),
  outage: async ({ session, holds }) => {
    if (session.state === 'running') await holds.holdForProblem(session, new NodeUnavailableError());
  },
} as const satisfies Record<string, (reading: ReadingWorld, log: PretendLog) => Promise<unknown>>;
type ActName = keyof typeof ACTS;

const calm = (work: () => Promise<unknown>) => async (): Promise<void> => {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof ExpectedError)) throw error;
  }
};

async function tell(play: Play, world: SessionWorld, names: readonly ActName[], output: readonly string[]): Promise<string> {
  const log = new PretendLog((label) => play.pause(label, () => undefined));
  const reading = new ReadingWorld({ world, savedLog: () => log, maxBytes: 1000, folder: '/nowhere' });
  reading.lines = output.map((line) => `${line}\n`);
  world.podman.pause = (label, arrives) => play.pause(label, arrives);
  const mustCancel = new Set<string>();
  const act = (name: ActName): Promise<unknown> => {
    const { id, state } = world.stored();
    if (name === 'cancel' && state === 'running') mustCancel.add(id);
    return ACTS[name](reading, log);
  };
  const acts = names.map((name): [string, () => Promise<void>] => [name, calm(() => act(name))]);
  const actions = { reader: () => reading.follow('c1'), ...Object.fromEntries(acts) };
  const check = (): void => {
    const session = world.stored();
    if (session.cancelling) mustCancel.add(session.id);
    const isOver = session.state !== 'running' || session.ending;
    if (!isOver) expect(log.lines.length, 'the database is past the log').toBeGreaterThanOrEqual(session.stream_line_offset);
    if (log.linesWhenCompressed !== null) expect(log.lines.length, 'a line is written after the compressing').toBe(log.linesWhenCompressed);
  };
  await play.run(actions, {
    check,
    restart: () => {
      throw new Error('No restart is asked for');
    },
  });
  const session = world.stored();
  expect(log.lines, 'a line is lost, moved or written twice').toEqual(reading.lines.slice(0, log.lines.length));
  const calls = world.eventKinds().filter((kind) => kind === 'tool_call').length;
  const written = log.lines.filter((line) => line === 'tool\n').length;
  expect(calls).toBeLessThanOrEqual(written);
  if (session.stop?.kind === 'stalled') expect(calls, 'a stall check overlooks a line').toBe(written);
  if (session.state === 'waiting_input') expect(log.lines).toEqual(reading.lines);
  if (mustCancel.size > 0) expect(session.state, 'a cancel is lost').toBe('cancelled');
  if (session.stop?.kind === 'stalled')
    expect(session, 'a working agent is stopped').toMatchObject({ state: 'failed', open_tool_calls: 0 });
  expect(reading.waits, 'the reader failed').toEqual([]);
  if (session.container_id === 'c2') expect(session.stream_line_offset).toBe(0);
  expect(reading.logTurns.isHeld(session.id)).toBe(false);
  if (session.archived_at !== null) return 'archived';
  return session.ending ? 'outage' : session.state;
}

const SETS: [ActName[], string[], string[]][] = [
  [['cancel'], ['id', 'tool', 'wait'], ['cancelled']],
  [['cancel'], ['id', 'quota'], ['cancelled']],
  [['cancel'], ['id', 'done'], ['cancelled', 'completed']],
  [['cancel'], ['id'], ['cancelled', 'failed']],
  [['archive'], ['id', 'tool', 'wait'], ['archived']],
  [['stall'], ['id', 'tool', 'tool done', 'wait'], ['failed', 'waiting_input']],
  [['next container'], ['id', 'wait'], ['running', 'waiting_input']],
  [['outage'], ['id', 'tool', 'wait'], ['outage', 'waiting_input']],
  [['outage', 'cancel'], ['id', 'tool', 'wait'], ['cancelled']],
  [['archive', 'stall'], ['id', 'wait'], ['archived']],
  [['cancel', 'next container'], ['id', 'wait'], ['cancelled']],
];

it.each(SETS)(
  'the reader and %j keep the log and the database together in every order',
  { timeout: 120_000 },
  async (names, output, ends) => {
    const newWorld = worldsOf();
    const reached = new Set<string>();
    await everyOrder({}, async (play) => void reached.add(await tell(play, newWorld('running'), names, output)));
    expect([...reached].sort()).toEqual(ends);
  },
);
