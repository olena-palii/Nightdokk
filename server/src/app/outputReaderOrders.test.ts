import { expect, it } from 'vitest';
import { ExpectedError } from '../core/errors.ts';
import { isClosing } from '../core/session.ts';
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
  'next container': async (reading) => {
    const { turns, podman } = reading.world;
    await turns.turn(reading.session.id, { turn: 'change', outlasts: 'nothing' }, async (isFree) => {
      if (!isFree || reading.session.state !== 'waiting_input') return;
      await podman.pause('start the next container', () => undefined);
      if (!isClosing(reading.session) && reading.session.archived_at === null) reading.goOn();
    });
  },
  outage: (reading) => reading.holds.holdForProblem(reading.session, new Error('gone')),
} as const satisfies Record<string, (reading: ReadingWorld, log: PretendLog) => Promise<unknown>>;
type ActName = keyof typeof ACTS;

const calm = (work: () => Promise<unknown>) => async (): Promise<void> => {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof ExpectedError)) throw error;
  }
};

async function tell(play: Play, world: SessionWorld, names: readonly ActName[], output: readonly string[]): Promise<void> {
  const log = new PretendLog((label) => play.pause(label, () => undefined));
  const reading = new ReadingWorld({ world, savedLog: () => log, maxBytes: 1000, folder: '/nowhere' });
  reading.lines = output.map((line) => `${line}\n`);
  world.podman.pause = (label, arrives) => play.pause(label, arrives);
  const acts = names.map((name): [string, () => Promise<void>] => [name, calm(() => ACTS[name](reading, log))]);
  const actions = { reader: () => reading.follow('c1'), ...Object.fromEntries(acts) };
  const check = (): void => {
    const session = world.stored();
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
  expect(calls).toBeLessThanOrEqual(log.lines.filter((line) => line === 'tool\n').length);
  if (session.state === 'waiting_input') expect(log.lines).toEqual(reading.lines);
  expect(reading.waits, 'the reader failed').toEqual([]);
  if (session.container_id === 'c2') expect(session.stream_line_offset).toBe(0);
  expect(reading.logTurns.isHeld(session.id)).toBe(false);
}

const SETS: [ActName[], string[]][] = [
  [['cancel'], ['id', 'tool', 'wait']],
  [['archive'], ['id', 'tool', 'wait']],
  [['stall'], ['id', 'tool', 'tool done', 'wait']],
  [['next container'], ['id', 'wait']],
  [['outage'], ['id', 'tool', 'wait']],
  [
    ['archive', 'stall'],
    ['id', 'wait'],
  ],
  [
    ['cancel', 'next container'],
    ['id', 'wait'],
  ],
];

it.each(SETS)('the reader and %j keep the log and the database together in every order', { timeout: 120_000 }, async (names, output) => {
  const newWorld = worldsOf();
  expect(await everyOrder({}, (play) => tell(play, newWorld('running'), names, output))).toBeGreaterThan(5);
});
