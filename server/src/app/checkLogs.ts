import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { ExpectedError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import { read } from '../core/model.ts';
import { CommitSha } from '../core/project.ts';
import { O_CREAT, O_RDONLY, O_TRUNC, withExpectedErrors, withFile, writeFlushed } from './logFiles.ts';
import type { CheckLogs } from './runs.ts';

const END_BYTES = 64 * 1024;

async function readEnd(handle: FileHandle): Promise<string> {
  const { size } = await handle.stat();
  const length = Math.min(size, END_BYTES);
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length);
  return buffer.toString('utf-8', 0, bytesRead);
}

export class CheckLogFiles implements CheckLogs {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  async write(runId: string, commit: string, lines: Iterable<string>): Promise<void> {
    const file = this.#fileOf(runId, commit);
    await withExpectedErrors(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await writeFlushed(file, O_CREAT | O_TRUNC, Buffer.from(`${[...lines].join('\n')}\n`));
    });
  }

  async read(runId: string, commit: string): Promise<string | null> {
    const file = this.#fileOf(runId, commit);
    try {
      const text = await withExpectedErrors(() => withFile(file, O_RDONLY, readEnd));
      return text.replace(/\r\n?/g, '\n');
    } catch (error) {
      if (error instanceof ExpectedError) return null;
      throw error;
    }
  }

  #fileOf(runId: string, commit: string): string {
    return path.join(this.#folder, read(Id, runId), `${read(CommitSha, commit)}.log`);
  }
}
