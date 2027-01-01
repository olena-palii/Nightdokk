import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { expect, it, onTestFinished, vi } from 'vitest';
import { InvalidValueError } from '../core/errors.ts';
import { Locks } from '../core/lock.ts';
import { ID, idOf } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import type { Spawn } from './background.ts';
import { LogArchive } from './logArchive.ts';
import { SavedLog } from './savedLog.ts';

const LOG = 'first line\nsecond line\n';
const LIMIT = 100;
const FAILURE = `The log of session ${ID} stays uncompressed`;

function newArchive({ maxStreamBytes = LIMIT } = {}) {
  const folder = path.join(temporaryFolder(), 'logs');
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const logTurns = new Locks('log');
  const spawn = vi.fn<Spawn>();
  const logs = new LogArchive({ logTurns, spawn }, { folder, maxStreamBytes }, log);
  const write = (id: string, content = LOG): string => {
    mkdirSync(path.join(folder, id), { recursive: true });
    const stream = path.join(folder, id, 'stream.jsonl');
    writeFileSync(stream, content);
    return stream;
  };
  return { folder, log, spawn, logTurns, logs, write, stream: write(ID) };
}

function expectArchived(stream: string, content = LOG): void {
  expect(lstatSync(`${stream}.gz`).isFile()).toBe(true);
  expect(gunzipSync(readFileSync(`${stream}.gz`)).toString()).toBe(content);
  expect(existsSync(stream)).toBe(false);
  expect(lstatSync(`${stream}.gz.tmp`, { throwIfNoEntry: false })).toBeUndefined();
}

function expectKept(stream: string, log: { error: ReturnType<typeof vi.fn> }, reason: string): void {
  expect(log.error.mock.calls).toEqual([[FAILURE, expect.objectContaining({ message: expect.stringContaining(reason) as string })]]);
  expect(existsSync(`${stream}.gz`)).toBe(false);
  expect(lstatSync(`${stream}.gz.tmp`, { throwIfNoEntry: false })).toBeUndefined();
}

it('a leftover temporary file is replaced', async () => {
  const { logs, log, stream } = newArchive();
  writeFileSync(`${stream}.gz.tmp`, 'half of an archive');
  await logs.compress(ID);
  expectArchived(stream);
  expect(log.error).not.toHaveBeenCalled();
});

it.each(['keep me', null])('a link at the temporary path is not followed', async (before) => {
  const { logs, stream } = newArchive();
  const target = path.join(path.dirname(stream), 'target');
  if (before !== null) writeFileSync(target, before);
  symlinkSync(target, `${stream}.gz.tmp`);
  await logs.compress(ID);
  expectArchived(stream);
  expect(existsSync(target) ? readFileSync(target, 'utf-8') : null).toBe(before);
});

it('a pipe in place of the log is refused without waiting', async () => {
  const { logs, log, stream } = newArchive();
  renameSync(stream, `${stream}.old`);
  execFileSync('/usr/bin/env', ['mkfifo', stream]);
  await logs.compress(ID);
  expectKept(stream, log, 'Not a regular file');
  expect(lstatSync(stream).isFIFO()).toBe(true);
});

it.each([
  [100, true],
  [101, false],
])('a log over the limit is refused and kept', async (size, isArchived) => {
  const { logs, log, stream } = newArchive();
  truncateSync(stream, size);
  await logs.compress(ID);
  if (isArchived) expectArchived(stream, LOG.padEnd(size, '\0'));
  else expectKept(stream, log, 'over 100 bytes');
  expect(existsSync(stream)).toBe(!isArchived);
});

it('a log that grows past the limit while it is read is kept whole', async () => {
  const { logs, log, stream } = newArchive();
  const { open } = fs;
  let growths = 0;
  onTestFinished(() => void vi.restoreAllMocks());
  vi.spyOn(fs, 'open').mockImplementation(async (file, flags, mode) => {
    const handle = await open(file, flags, mode);
    if (file !== stream) return handle;
    const read = handle.read.bind(handle) as (...rest: unknown[]) => Promise<{ bytesRead: number; buffer: Buffer }>;
    handle.read = async (...rest: unknown[]) => {
      const found = await read(...rest);
      growths += 1;
      if (growths > 50) throw new Error('the log is read without an end');
      appendFileSync(stream, 'more lines\n');
      return found;
    };
    return handle;
  });
  await logs.compress(ID);
  expectKept(stream, log, 'over 100 bytes');
  expect(growths).toBe(9);
  expect(readFileSync(stream, 'utf-8')).toBe(LOG + 'more lines\n'.repeat(growths));
});

it('a marker that cannot be read does not keep the log from its archive', async () => {
  const { logs, log, stream } = newArchive();
  const marker = path.join(path.dirname(stream), 'stream.pending');
  writeFileSync(marker, '');
  await logs.compress(ID);
  expectArchived(stream);
  expect(existsSync(marker)).toBe(false);
  expect(log.error).not.toHaveBeenCalled();
});

it.each(['stream.jsonl.gz', 'STREAM.JSONL.GZ'])('a new log does not replace the archive', async (name) => {
  const { logs, log, stream } = newArchive();
  const before = gzipSync('already here');
  const archive = path.join(path.dirname(stream), name);
  writeFileSync(archive, before);
  const isSameFile = existsSync(`${stream}.gz`);
  await logs.compress(ID);
  expect(readFileSync(archive).equals(before)).toBe(true);
  if (!isSameFile) return;
  expect(readFileSync(stream, 'utf-8')).toBe(LOG);
  expect(existsSync(`${stream}.gz.tmp`)).toBe(false);
  expect(log.error.mock.calls).toEqual([[FAILURE, expect.objectContaining({ code: 'EEXIST' })]]);
});

it('a session without a log needs no archive', async () => {
  const { folder, logs, log } = newArchive();
  await logs.compress(idOf(2));
  expect(existsSync(path.join(folder, idOf(2)))).toBe(false);
  expect(log.error).not.toHaveBeenCalled();
});

it('a log is not compressed while somebody else writes to it', async () => {
  const { logs, logTurns, stream } = newArchive();
  const session = { container_id: 'one', stream_line_offset: 0 };
  const saved = new SavedLog(path.dirname(stream));
  const begun = Promise.withResolvers<undefined>();
  const written = logTurns.hold(ID, async () => {
    begun.resolve(undefined);
    await saved.open(session);
    for (let line = 1; line <= 10; line += 1) await saved.save(Buffer.from('more\n'), session);
    expect(existsSync(stream)).toBe(true);
    expect(existsSync(`${stream}.gz`)).toBe(false);
  });
  await begun.promise;
  await Promise.all([written, logs.compress(ID)]);
  expectArchived(stream, LOG + 'more\n'.repeat(10));
});

it('a bad log does not hold back the next one', async () => {
  const { logs, log, spawn, write, stream: bad } = newArchive();
  const good = write(idOf(2));
  const outside = path.join(temporaryFolder(), 'outside');
  renameSync(bad, outside);
  symlinkSync(outside, bad);
  logs.compressLeftOver([ID, idOf(2)]);
  expect(existsSync(good)).toBe(true);
  expect(spawn).toHaveBeenCalledTimes(1);
  await spawn.mock.calls[0]?.[0]();
  expectArchived(good);
  expect(lstatSync(bad).isSymbolicLink()).toBe(true);
  expect(existsSync(`${bad}.gz`)).toBe(false);
  expect(readFileSync(outside, 'utf-8')).toBe(LOG);
  expect(log.error.mock.calls).toEqual([[FAILURE, expect.objectContaining({ code: 'ELOOP' })]]);
});

it('a compression that failed can be repeated', async () => {
  const { logs, log, stream } = newArchive();
  mkdirSync(`${stream}.gz.tmp`);
  await logs.compress(ID);
  expect(log.error).toHaveBeenCalledTimes(1);
  expect(readFileSync(stream, 'utf-8')).toBe(LOG);
  rmdirSync(`${stream}.gz.tmp`);
  await logs.compress(ID);
  expectArchived(stream);
});

it.each(['..', 'notes', '../other', ''])('only the id of a session leads to a log, not %j', async (name) => {
  const { folder, logs, log, write } = newArchive();
  const outside = write(path.join('..', 'other'));
  const notes = write('notes');
  expect(() => logs.folderOf(name)).toThrow(InvalidValueError);
  await logs.compress(name);
  expect(log.error.mock.calls).toEqual([[`The log of session ${name} stays uncompressed`, expect.any(InvalidValueError)]]);
  for (const stream of [outside, notes]) expect(readFileSync(stream, 'utf-8')).toBe(LOG);
  expect(logs.folderOf(ID)).toBe(path.join(folder, ID));
});

it('finds the folders that still have a log', async () => {
  const { folder, logs, write } = newArchive();
  write('notes');
  write(idOf(2));
  await logs.compress(idOf(2));
  writeFileSync(path.join(folder, 'stream.jsonl'), LOG);
  expect((await logs.foldersWithLog()).sort()).toEqual([ID, 'notes']);
  const none = new LogArchive(
    { logTurns: new Locks('log'), spawn: vi.fn() },
    { folder: path.join(folder, 'none'), maxStreamBytes: 1 },
    {
      info: vi.fn(),
      warning: vi.fn(),
      error: vi.fn(),
    },
  );
  expect(await none.foldersWithLog()).toEqual([]);
});
