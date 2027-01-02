import { Buffer } from 'node:buffer';
import type { AddedText, FilePiece, FoundSecret, SessionFilesPort } from '../core/executor.ts';
import { NoSuchArtifactError } from '../core/errors.ts';

export class PretendAnswerFiles {
  readonly #written = new Map<string, string>();
  problem: Error | null = null;

  answer(session: string, content: string | Readonly<Record<string, string>>): void {
    this.#written.set(session, typeof content === 'string' ? content : JSON.stringify(content));
  }

  async readArtifact({ session, path, offset, size }: Parameters<SessionFilesPort['readArtifact']>[0]): Promise<FilePiece> {
    await Promise.resolve();
    if (this.problem !== null) throw this.problem;
    const content = path === 'comment-answers.json' ? this.#written.get(session) : undefined;
    if (content === undefined) throw new NoSuchArtifactError(`There is no ${path}`);
    const whole = Buffer.from(content);
    return { version: '1', content: whole.subarray(offset, offset + size), is_last: offset + size >= whole.length };
  }
}

export class PretendSearch {
  ready = true;
  secret: string | null = null;
  problem: Error | null = null;
  readonly searched: AddedText[] = [];

  isReady(): Promise<boolean> {
    return Promise.resolve(this.ready);
  }

  async findInTexts(texts: readonly AddedText[]): Promise<FoundSecret[]> {
    await Promise.resolve();
    if (this.problem !== null) throw this.problem;
    this.searched.push(...texts);
    const { secret } = this;
    return secret === null ? [] : texts.filter(({ text }) => text.includes(secret)).map(({ where }) => ({ rule: 'a-key', where }));
  }
}
