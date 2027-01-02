import fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { ReadingWorld } from '../test/readingWorld.ts';
import { LOSSES, type Lost, StoppedError, StoppingDisk } from '../test/stoppingDisk.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { worldsOf } from '../test/sessionWorld.ts';

const LINES = ['tool', 'text', 'new shape', 'progress', 'tool done'];
const ERRORS = ['Error: gone', 'half a li'];

type Trouble =
  | { readonly kind: 'breaks off'; readonly after: number; readonly errors: readonly string[] }
  | { readonly kind: 'is not saved'; readonly write: number }
  | { readonly kind: 'the disk fails once'; readonly step: number }
  | { readonly kind: 'the server stops'; readonly step: number; readonly lost: Lost };

const step = fc.integer({ min: 0, max: 60 });
const troubles: fc.Arbitrary<Trouble> = fc.oneof(
  fc.record({
    kind: fc.constant('breaks off' as const),
    after: fc.nat({ max: 7 }),
    errors: fc.array(fc.constantFrom(...ERRORS), { maxLength: 2 }),
  }),
  fc.record({ kind: fc.constant('is not saved' as const), write: fc.nat({ max: 8 }) }),
  fc.record({ kind: fc.constant('the disk fails once' as const), step }),
  fc.record({ kind: fc.constant('the server stops' as const), step, lost: fc.constantFrom(...LOSSES) }),
);

const outputs = fc
  .array(fc.constantFrom(...LINES), { maxLength: 5 })
  .map((lines) => ['id', ...lines, 'done'].map((line, index) => (line === 'text' ? `text ${String(index)}` : line)));

class Story {
  readonly world: ReadingWorld;
  readonly #output: readonly string[];
  readonly #disk: StoppingDisk;
  #failsAt = Infinity;

  constructor(world: ReadingWorld, disk: StoppingDisk, output: readonly string[]) {
    this.world = world;
    this.#disk = disk;
    this.#output = output;
    const { usage, events } = world.records;
    const recordUsage = usage.recordUsage.bind(usage);
    const appendEvent = events.appendEvent.bind(events);
    vi.spyOn(usage, 'recordUsage').mockImplementation((...given) => {
      this.#mayRefuse();
      return recordUsage(...given);
    });
    vi.spyOn(events, 'appendEvent').mockImplementation((...given) => {
      this.#mayRefuse();
      return appendEvent(...given);
    });
  }

  #mayRefuse(): void {
    this.#failsAt -= 1;
    if (this.#failsAt === -1) throw new Error('database or disk is full');
  }

  async meets(trouble: Trouble | null): Promise<void> {
    const { world } = this;
    this.#prints(this.#output, trouble?.kind === 'breaks off' ? trouble : null);
    this.#failsAt = trouble?.kind === 'is not saved' ? trouble.write : Infinity;
    if (trouble !== null && 'step' in trouble) this.#disk.breakAt(trouble.step, trouble.kind);
    world.onWait = () => {
      if (this.#disk.isStopped) throw new StoppedError();
      this.#prints(this.#output, null);
    };
    await world.follow('c1').catch((error: unknown) => {
      if (!(error instanceof StoppedError)) throw error;
    });
    this.#disk.breakAt(Infinity, 'the disk fails once');
    if (trouble?.kind !== 'the server stops') return;
    this.#disk.startAgain(trouble.lost);
    world.restart();
  }

  #prints(output: readonly string[], cut: { after: number; errors: readonly string[] } | null): void {
    const lines = cut === null ? output : [...output.slice(0, cut.after), ...cut.errors];
    this.world.lines = lines.map((line) => `${line}\n`);
    this.world.isCutOff = cut !== null;
  }
}

it('every line is saved once and every event is handled once, whatever fails', { timeout: 1_200_000 }, async () => {
  const newWorld = worldsOf();
  await fc.assert(
    fc.asyncProperty(outputs, fc.array(troubles, { maxLength: 4 }), async (output, story) => {
      const root = temporaryFolder();
      const disk = new StoppingDisk(root);
      const session = newWorld('running');
      session.podman.pause = (label) => Promise.resolve(disk.isStopped && label.startsWith('stop') ? 'refused' : 'works');
      const world = new ReadingWorld({ world: session, folder: root, maxEvents: 1000, maxBytes: 100_000 });
      const reader = new Story(world, disk, output);
      for (const trouble of [...story, null]) await reader.meets(trouble);
      await session.stops.carryOut(world.session.id);
      vi.restoreAllMocks();

      expect(world.session.state).toBe('completed');
      const saved = world.savedText().split('\n');
      expect(saved.filter((line) => line !== '' && !ERRORS.includes(line))).toEqual(output);
      const count = (line: string): number => output.filter((each) => each === line).length;
      const kinds = world.world.eventKinds();
      expect(kinds.filter((kind) => kind === 'tool_call')).toHaveLength(count('tool') + count('progress'));
      expect(kinds.filter((kind) => kind === 'warning')).toHaveLength(Math.min(1, count('new shape')));
      expect(world.session.stream_line_offset).toBe(output.length);
    }),
  );
});
