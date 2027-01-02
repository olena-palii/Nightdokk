import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { ExpectedError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import type { Log } from '../core/log.ts';
import { InvalidDataError, read } from '../core/model.ts';
import { guarded } from './background.ts';
import {
  flush,
  logFilesIn,
  type LogFiles,
  O_CREAT,
  O_EXCL,
  O_RDONLY,
  O_WRONLY,
  removeFolder,
  removeHalfLine,
  removeIfThere,
  sizeOf,
  withExpectedErrors,
  withFile,
} from './logFiles.ts';
import type { SessionHost } from './sessions.ts';

const CHUNK_BYTES = 1024 * 1024;

async function* chunksOf(source: fs.FileHandle, stream: string, maxBytes: number): AsyncGenerator<Uint8Array> {
  let total = 0;
  for (;;) {
    const { bytesRead, buffer } = await source.read(Buffer.allocUnsafe(CHUNK_BYTES), 0, CHUNK_BYTES, null);
    if (bytesRead === 0) return;
    total += bytesRead;
    if (total > maxBytes) throw new ExpectedError(`The log is over ${String(maxBytes)} bytes: ${stream}`);
    yield buffer.subarray(0, bytesRead);
  }
}

const compressTo = (temporary: string, stream: string, maxBytes: number): Promise<void> =>
  withFile(stream, O_RDONLY, async (source) => {
    if (!(await source.stat()).isFile()) throw new ExpectedError(`Not a regular file: ${stream}`);
    await withFile(temporary, O_WRONLY | O_CREAT | O_EXCL, async (output) => {
      await pipeline(chunksOf(source, stream, maxBytes), createGzip({ level: 9 }), (compressed) => output.writeFile(compressed));
      await output.sync();
    });
  });

function unlessDamaged(error: unknown): void {
  if (!(error instanceof InvalidDataError)) throw error;
}

async function archiveStream({ folder, stream }: LogFiles, maxBytes: number): Promise<void> {
  if ((await sizeOf(stream)) === null) return;
  const archive = `${stream}.gz`;
  const temporary = `${archive}.tmp`;
  await removeIfThere(temporary);
  try {
    await compressTo(temporary, stream, maxBytes);
    await fs.link(temporary, archive);
  } finally {
    await removeIfThere(temporary);
  }
  await flush(folder);
  await fs.unlink(stream);
}

export interface LogStorage {
  readonly folder: string;
  readonly maxStreamBytes: number;
}

export class LogArchive {
  readonly #host: Pick<SessionHost, 'logTurns' | 'spawn'>;
  readonly #storage: LogStorage;
  readonly #log: Log;

  constructor(host: Pick<SessionHost, 'logTurns' | 'spawn'>, storage: LogStorage, log: Log) {
    this.#host = host;
    this.#storage = storage;
    this.#log = log;
  }

  folderOf(sessionId: string): string {
    return path.join(this.#storage.folder, read(Id, sessionId));
  }

  async compress(sessionId: string): Promise<void> {
    const archive = async (): Promise<void> => {
      const files = logFilesIn(this.folderOf(sessionId));
      await removeHalfLine(files).catch(unlessDamaged);
      await removeIfThere(files.marker);
      await archiveStream(files, this.#storage.maxStreamBytes);
    };
    const failure = `The log of session ${sessionId} stays uncompressed`;
    await this.#host.logTurns.hold(sessionId, () => guarded(this.#log, archive, failure));
  }

  async delete(sessionId: string): Promise<void> {
    const folder = this.folderOf(sessionId);
    await this.#host.logTurns.hold(sessionId, () => withExpectedErrors(() => removeFolder(folder)));
  }

  compressLeftOver(sessionIds: Iterable<string>): void {
    this.#host.spawn(async () => {
      for (const sessionId of sessionIds) await this.compress(sessionId);
    }, 'The logs that were left over stay uncompressed');
  }

  async foldersWithLog(): Promise<string[]> {
    const folders: string[] = [];
    for await (const log of fs.glob('*/stream.jsonl', { cwd: this.#storage.folder })) folders.push(path.dirname(log));
    return folders;
  }
}
