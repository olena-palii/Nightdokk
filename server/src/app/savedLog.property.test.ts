import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ID } from '../test/samples.ts';
import { LOSSES, type Lost, StoppedError, StoppingDisk } from '../test/stoppingDisk.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { type ReadTo, SavedLog } from './savedLog.ts';

const LOG = ['event 0\n', 'text 1\n', 'text 1\n', 'event 3'];
const ERRORS = ['Error: gone\n', 'half a line'];
const withoutEnd = (line: string): string => line.trimEnd();

interface Read {
  readonly lines: number;
  readonly errors: readonly string[];
  readonly end: { readonly kind: 'goes on' | 'is not saved' } | { readonly kind: 'stops'; readonly step: number; readonly lost: Lost };
}

const reads: fc.Arbitrary<Read> = fc.record({
  lines: fc.integer({ min: 0, max: LOG.length }),
  errors: fc.array(fc.constantFrom(...ERRORS), { maxLength: 1 }),
  end: fc.oneof(
    fc.record({ kind: fc.constantFrom('goes on' as const, 'is not saved' as const) }),
    fc.record({ kind: fc.constant('stops' as const), step: fc.integer({ min: 0, max: 45 }), lost: fc.constantFrom(...LOSSES) }),
  ),
});

interface Known {
  session: ReadTo;
  lines: number;
}

async function readLog(folder: string, known: Known, { lines, errors, end }: Read): Promise<void> {
  const saved = new SavedLog(folder);
  await saved.open(known.session);
  const output = [...LOG.slice(0, lines), ...errors];
  for (const [index, line] of output.entries()) {
    const { session } = known;
    if (index < session.stream_line_offset) continue;
    const raw = Buffer.from(line);
    const expected = (await saved.size()) + (await saved.growsBy(raw, session));
    await saved.save(raw, session);
    expect(await saved.size(), 'the check and the write disagree').toBe(expected);
    known.lines = Math.max(known.lines, Math.min(index + 1, lines));
    const isSaved = index < output.length - 1 || end.kind !== 'is not saved';
    if (line.startsWith('event') && isSaved) known.session = { ...session, stream_line_offset: index + 1 };
  }
}

async function readUntilTheStop(disk: StoppingDisk, folder: string, known: Known, read: Read): Promise<void> {
  disk.breakAt(read.end.kind === 'stops' ? read.end.step : Infinity, 'the server stops');
  try {
    await readLog(folder, known, read);
  } catch (error) {
    if (!(error instanceof StoppedError)) throw error;
  }
  if (read.end.kind === 'stops') disk.startAgain(read.end.lost);
}

it('every saved line is kept once and counted as written', { timeout: 1_200_000 }, async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(reads, { maxLength: 5 }), async (stories) => {
      const root = temporaryFolder();
      const folder = path.join(root, 'logs', ID);
      const disk = new StoppingDisk(root);
      const known: Known = { session: { container_id: '1', stream_line_offset: 0 }, lines: 0 };
      for (const read of [...stories, { lines: LOG.length, errors: [], end: { kind: 'goes on' } } satisfies Read]) {
        await readUntilTheStop(disk, folder, known, read);
        const stream = path.join(folder, 'stream.jsonl');
        const saved = existsSync(stream) ? readFileSync(stream, 'utf-8').split('\n') : [];
        const agent = saved.filter((line) => line.startsWith('event') || line.startsWith('text'));
        expect(agent.slice(0, known.lines)).toEqual(LOG.slice(0, known.lines).map(withoutEnd));
      }
      const all = readFileSync(path.join(folder, 'stream.jsonl'), 'utf-8').split('\n');
      const whole = new Set([...LOG, ...ERRORS, ''].map(withoutEnd));
      expect(all.filter((line) => !whole.has(line))).toEqual([]);
      expect(all.filter((line) => line.startsWith('event') || line.startsWith('text'))).toEqual(LOG.map(withoutEnd));
    }),
    { numRuns: 5 * (fc.readConfigureGlobal().numRuns ?? 100) },
  );
});
