import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { ExpectedError } from '../core/errors.ts';
import { Locks } from '../core/lock.ts';
import { ID } from '../test/samples.ts';
import { LOSSES, type Lost, StoppedError, StoppingDisk, type Trouble } from '../test/stoppingDisk.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { LogArchive } from './logArchive.ts';
import { type ReadTo, SavedLog } from './savedLog.ts';

const FIRST = ['event 0\n', 'text 1\n', 'text 1\n', 'event 3'];
const SECOND = ['text a\n', 'a longer text b\n', 'event c\n'];
const ERROR = 'Error: the connection is gone\n';
const WHOLE = [...FIRST, ...SECOND].map((line) => line.trimEnd());
const KNOWN = new Set([...WHOLE, ERROR.trimEnd()]);

class Story {
  readonly folder = path.join(temporaryFolder(), 'logs', ID);
  readonly disk = new StoppingDisk(path.dirname(path.dirname(this.folder)));
  readonly log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  saved: ReadTo = { container_id: 'first', stream_line_offset: 0 };
  confirmed = 0;
  keepsBoth = false;

  readonly parts: readonly (() => Promise<void>)[] = [
    () => this.read([...FIRST.slice(0, 2), ERROR]),
    () => this.read([...FIRST.slice(0, 3), ERROR]),
    () => this.read(FIRST),
    () => this.goOn(),
    () => this.read(SECOND),
    () => this.archive(),
  ];

  #content(): Buffer {
    const stream = path.join(this.folder, 'stream.jsonl');
    const isArchived = !existsSync(stream) && existsSync(`${stream}.gz`);
    if (isArchived) return gunzipSync(readFileSync(`${stream}.gz`));
    return existsSync(stream) ? readFileSync(stream) : Buffer.alloc(0);
  }

  check(): void {
    const lines = this.#content()
      .toString()
      .split('\n')
      .filter((line) => line !== '');
    for (const line of lines) expect(KNOWN).toContain(line);
    const fromAgents = lines.filter((line) => line !== ERROR.trimEnd());
    expect(fromAgents).toEqual(WHOLE.slice(0, fromAgents.length));
    expect(fromAgents.length).toBeGreaterThanOrEqual(this.confirmed);
  }

  async read(lines: readonly string[]): Promise<void> {
    const before = this.saved.container_id === 'first' ? 0 : FIRST.length;
    const log = new SavedLog(this.folder);
    await log.open(this.saved);
    this.check();
    for (const [index, line] of lines.entries()) {
      if (index < this.saved.stream_line_offset) continue;
      const raw = Buffer.from(line);
      const expected = (await log.size()) + (await log.growsBy(raw, this.saved));
      const position = await log.save(raw, this.saved);
      expect(await log.size()).toBe(expected);
      expect(
        this.#content()
          .subarray(position, position + raw.length)
          .toString(),
      ).toBe(line);
      this.disk.step('commit');
      if (line !== ERROR) this.confirmed = Math.max(this.confirmed, before + index + 1);
      if (line.startsWith('event')) this.saved = { ...this.saved, stream_line_offset: index + 1 };
    }
  }

  goOn(): Promise<void> {
    this.saved = { container_id: 'second', stream_line_offset: 0 };
    return Promise.resolve();
  }

  async archive(): Promise<void> {
    const host = { logTurns: new Locks('log'), spawn: vi.fn() };
    await new LogArchive(host, { folder: path.dirname(this.folder), maxStreamBytes: 1000 }, this.log).compress(ID);
    const error = this.log.error.mock.calls.pop()?.[1] as NodeJS.ErrnoException | undefined;
    if (error !== undefined && error.code !== 'EEXIST') throw error;
    this.keepsBoth = error !== undefined;
    expect(existsSync(path.join(this.folder, 'stream.jsonl'))).toBe(this.keepsBoth);
    this.disk.step('the archive is over');
  }

  async run(lost: Lost = 'nothing'): Promise<void> {
    for (const part of this.parts) {
      for (let tries = 1; ; tries += 1) {
        try {
          await part();
          break;
        } catch (error) {
          const isTrouble = error instanceof StoppedError || (error as Error).message.startsWith('EIO');
          if (!isTrouble || tries > 1) throw error;
          if (this.disk.isStopped) this.disk.startAgain(lost);
        }
      }
    }
    this.check();
    expect(this.confirmed).toBe(WHOLE.length);
    const archive = path.join(this.folder, 'stream.jsonl.gz');
    const lines = gunzipSync(readFileSync(archive)).toString().split('\n');
    expect(lines.filter((line) => WHOLE.includes(line))).toEqual(WHOLE);
    for (const left of ['stream.pending', 'stream.jsonl.gz.tmp']) expect(existsSync(path.join(this.folder, left))).toBe(false);
  }
}

const TROUBLES: readonly (readonly [string, Trouble, Lost])[] = [
  ['the disk fails', 'the disk fails once', 'nothing'],
  ...LOSSES.map((lost) => [`the server stops and loses ${lost}`, 'the server stops', lost] as const),
];

it.each(TROUBLES)('no line is lost, cut or written twice when %s at any step', { timeout: 60_000 }, async (_, trouble, lost) => {
  const calm = new Story();
  await calm.run();
  const { steps } = calm.disk;
  for (const step of ['rename to stream.pending', 'half of the write to stream.jsonl', 'commit', 'link to stream.jsonl.gz']) {
    expect(steps).toContain(step);
  }
  for (const [index, name] of steps.entries()) {
    const story = new Story();
    story.disk.breakAt(index, trouble);
    await story.run(lost).catch((error: unknown) => {
      throw new Error(`${trouble} at step ${String(index)}, ${name}`, { cause: error });
    });
  }
});

it.each(LOSSES)('an archive that stops twice at the same step is finished later, when the server lost %s', async (lost) => {
  const calm = new Story();
  await calm.read(FIRST);
  const before = calm.disk.steps.length;
  await calm.archive();
  const steps = calm.disk.steps.slice(before);
  expect(steps).toContain('before the write to stream.jsonl.gz.tmp');
  for (const [index, name] of steps.entries()) {
    const story = new Story();
    await story.read(FIRST);
    let stopped = 0;
    for (let tries = 0; tries < 2; tries += 1) {
      story.disk.breakAtNext(name, 'the server stops');
      await story.archive().catch(() => undefined);
      if (!story.disk.isStopped) continue;
      stopped += 1;
      story.disk.startAgain(lost);
    }
    story.disk.breakAt(Infinity, 'the server stops');
    await story.archive();
    story.check();
    const isNamed = steps.indexOf('link to stream.jsonl.gz') < index;
    expect(isNamed || !story.keepsBoth, name).toBe(true);
    expect(isNamed || stopped === 2, name).toBe(true);
  }
});

it.each(LOSSES)('a log is archived without half a line when its last write broke off and the server lost %s', async (lost) => {
  const calm = new Story();
  await calm.read(FIRST);
  for (const index of calm.disk.steps.keys()) {
    const story = new Story();
    story.disk.breakAt(index, 'the server stops');
    await expect(story.read(FIRST)).rejects.toThrow(StoppedError);
    story.disk.startAgain(lost);
    await story.archive();
    story.check();
    expect(existsSync(path.join(story.folder, 'stream.jsonl'))).toBe(false);
  }
});

async function withHalfALine(): Promise<Story> {
  const story = new Story();
  await story.read(FIRST.slice(0, 2));
  story.disk.breakAtNext('half of the write to stream.jsonl', 'the server stops');
  await expect(story.read(FIRST)).rejects.toThrow(StoppedError);
  story.disk.startAgain('new names');
  story.disk.breakAt(Infinity, 'the server stops');
  expect(() => story.check()).toThrow();
  return story;
}

it('half a line that was cut does not come back after a power cut while the log is archived', async () => {
  const calm = await withHalfALine();
  const before = calm.disk.steps.length;
  await calm.archive();
  const steps = calm.disk.steps.slice(before);
  expect(steps.slice(0, 3)).toEqual(['cut stream.jsonl', 'flush stream.jsonl', 'unlink stream.pending']);
  for (const index of steps.keys()) {
    const story = await withHalfALine();
    story.disk.breakAt(index, 'the server stops');
    await story.archive().catch(() => undefined);
    expect(story.disk.isStopped).toBe(true);
    story.disk.startAgain('contents');
    await story.archive();
    story.check();
  }
});

it('half a line is removed also when the next container opens the log', async () => {
  const story = await withHalfALine();
  await new SavedLog(story.folder).open({ container_id: 'second', stream_line_offset: 0 });
  story.check();
  expect(existsSync(path.join(story.folder, 'stream.pending'))).toBe(false);
});

it('a line that was written but not flushed is flushed before the next reader counts it', async () => {
  const calm = new Story();
  await calm.read(FIRST);
  const flushes = [...calm.disk.steps.entries()].filter(([, name]) => name === 'flush stream.jsonl').map(([index]) => index);
  expect(flushes).toHaveLength(FIRST.length);
  for (const index of flushes) {
    const story = new Story();
    story.disk.breakAt(index, 'the server stops');
    await expect(story.read(FIRST)).rejects.toThrow(StoppedError);
    story.disk.startAgain();
    await story.read(FIRST);
    story.disk.breakAt(0, 'the server stops');
    expect(() => story.disk.step('the computer loses power')).toThrow(StoppedError);
    story.disk.startAgain('names and contents');
    story.check();
  }
});

it('a line is written only after its marker, and both are flushed', async () => {
  const story = new Story();
  const log = new SavedLog(story.folder);
  await log.open(story.saved);
  await log.save(Buffer.from('event 0\n'), story.saved);
  const first = ['mkdir', `flush logs`, `flush ${path.basename(path.dirname(path.dirname(story.folder)))}`];
  const each = [
    'before the write to stream.pending.tmp',
    'half of the write to stream.pending.tmp',
    'flush stream.pending.tmp',
    'rename to stream.pending',
    `flush ${ID}`,
    'before the write to stream.jsonl',
    'half of the write to stream.jsonl',
    'flush stream.jsonl',
  ];
  expect(story.disk.steps.splice(0)).toEqual([...first, ...each]);
  await log.save(Buffer.from('event 1\n'), { ...story.saved, stream_line_offset: 1 });
  expect(story.disk.steps).toEqual(each);
});

it('a log that is not open, or whose last write failed, takes no line', async () => {
  const story = new Story();
  const log = new SavedLog(story.folder);
  const raw = Buffer.from('event 0\n');
  await expect(log.save(raw, story.saved)).rejects.toThrow('has to be opened first');
  await log.open(story.saved);
  story.disk.breakAt(story.disk.steps.length, 'the disk fails once');
  const failed = log.save(raw, story.saved);
  await expect(failed).rejects.toThrow(ExpectedError);
  await expect(failed).rejects.toThrow('EIO: i/o error');
  await expect(log.save(raw, story.saved)).rejects.toThrow('has to be opened first');
  await log.open(story.saved);
  expect(await log.save(raw, story.saved)).toBe(0);
});

it('works on the real disk, and does not follow a link', async () => {
  const folder = path.join(temporaryFolder(), 'logs', ID);
  const session = { container_id: 'first', stream_line_offset: 0 };
  const log = new SavedLog(folder);
  await log.open(session);
  expect(await log.size()).toBe(0);
  await log.save(Buffer.from('event 0\n'), session);
  expect(readFileSync(path.join(folder, 'stream.jsonl'), 'utf-8')).toBe('event 0\n');

  const other = path.join(path.dirname(folder), 'other');
  mkdirSync(other);
  const target = path.join(other, 'target');
  writeFileSync(target, 'keep me\n');
  symlinkSync(target, path.join(other, 'stream.jsonl'));
  const linked = new SavedLog(other);
  await linked.open(session);
  await expect(linked.save(Buffer.from('event 0\n'), session)).rejects.toThrow(ExpectedError);
  expect(readFileSync(target, 'utf-8')).toBe('keep me\n');
});

it('a damaged marker is an error and not an empty one', async () => {
  const folder = temporaryFolder();
  writeFileSync(path.join(folder, 'stream.pending'), '1\n1\n8\n');
  await expect(new SavedLog(folder).open({ container_id: '1', stream_line_offset: 1 })).rejects.toThrow('Not JSON');
  expect(existsSync(path.join(folder, 'stream.pending'))).toBe(true);
});
