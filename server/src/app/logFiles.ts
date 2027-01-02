import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { ExpectedError } from '../core/errors.ts';
import { model, readJson } from '../core/model.ts';

export const { O_APPEND, O_CREAT, O_EXCL, O_RDONLY, O_TRUNC, O_WRONLY } = constants;
const SAFELY = constants.O_NOFOLLOW | constants.O_NONBLOCK;

const LogMarker = model({
  container_id: z.string().nullable(),
  stream_line_offset: z.int().min(0),
  tail_from: z.int().min(0),
  size_before: z.int().min(0),
  size_after: z.int().min(0),
});
export type LogMarker = z.infer<typeof LogMarker>;

export interface LogFiles {
  readonly folder: string;
  readonly stream: string;
  readonly marker: string;
}

export function logFilesIn(folder: string): LogFiles {
  return { folder, stream: path.join(folder, 'stream.jsonl'), marker: path.join(folder, 'stream.pending') };
}

const isSystemError = (error: unknown): error is NodeJS.ErrnoException => error instanceof Error && 'errno' in error;
const isMissing = (error: unknown): boolean => isSystemError(error) && error.code === 'ENOENT';

export async function withExpectedErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isSystemError(error)) throw new ExpectedError(error.message, { cause: error });
    throw error;
  }
}

async function unlessMissing<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export async function withFile<T>(file: string, flags: number, work: (handle: fs.FileHandle) => Promise<T>): Promise<T> {
  const handle = await fs.open(file, flags | SAFELY, 0o600);
  try {
    return await work(handle);
  } finally {
    await handle.close();
  }
}

export const flush = (fileOrFolder: string): Promise<void> => withFile(fileOrFolder, O_RDONLY, (handle) => handle.sync());

export const writeFlushed = (file: string, flags: number, content: Uint8Array | Iterable<string>): Promise<void> =>
  withFile(file, O_WRONLY | flags, async (handle) => {
    await handle.writeFile(content);
    await handle.sync();
  });

export async function sizeOf(file: string): Promise<number | null> {
  return (await unlessMissing(fs.stat(file)))?.size ?? null;
}

export async function removeIfThere(file: string): Promise<void> {
  await unlessMissing(fs.unlink(file));
}

export async function removeFolder(folder: string): Promise<void> {
  const found = await unlessMissing(fs.lstat(folder));
  if (found?.isDirectory()) await fs.rm(folder, { recursive: true });
}

export async function replaceFile(file: string, content: Uint8Array | Iterable<string>): Promise<void> {
  const temporary = `${file}.tmp`;
  await writeFlushed(temporary, O_CREAT | O_TRUNC, content);
  await fs.rename(temporary, file);
  await flush(path.dirname(file));
}

export const writeMarker = ({ marker }: LogFiles, content: LogMarker): Promise<void> =>
  replaceFile(marker, Buffer.from(JSON.stringify(content)));

export async function removeHalfLine({ stream, marker }: LogFiles): Promise<LogMarker | null> {
  const text = await unlessMissing(withFile(marker, O_RDONLY, (handle) => handle.readFile('utf-8')));
  if (text === null) return null;
  const found = readJson(LogMarker, text);
  const size = await sizeOf(stream);
  if (size === null) return found;
  await withFile(stream, O_WRONLY, async (handle) => {
    if (found.size_before < size && size < found.size_after) await handle.truncate(found.size_before);
    await handle.sync();
  });
  return found;
}
