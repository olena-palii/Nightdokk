import fs from 'node:fs/promises';
import path from 'node:path';
import { ExpectedError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import { read } from '../core/model.ts';
import { CommitSha } from '../core/project.ts';
import { O_CREAT, O_RDONLY, O_TRUNC, withExpectedErrors, withFile, writeFlushed } from './logFiles.ts';
import type { CheckLogs } from './runs.ts';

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
      const text = await withExpectedErrors(() => withFile(file, O_RDONLY, (handle) => handle.readFile('utf-8')));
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
