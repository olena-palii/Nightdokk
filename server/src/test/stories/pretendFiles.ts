import { Buffer } from 'node:buffer';
import { NoSuchArtifactError } from '../../core/errors.ts';
import type { SessionFilesPort } from '../../core/executor.ts';
import { ANSWERS_FILE } from '../../core/requestComments.ts';

const nothing = (): Promise<void> => Promise.resolve();

export class PretendFiles {
  readonly #written = new Map<string, Map<string, Uint8Array>>();

  #of(session: string): Map<string, Uint8Array> {
    const found = this.#written.get(session) ?? new Map<string, Uint8Array>();
    this.#written.set(session, found);
    return found;
  }

  answer(session: string, prompt: string, texts: readonly string[]): void {
    const keys = [...prompt.matchAll(/^\[(\d+)\]/gm)].map((found) => found[1] ?? '');
    if (texts.length > keys.length) throw new Error(`The agent was told only ${String(keys.length)} comments`);
    const answers = Object.fromEntries(texts.map((text, index) => [keys[index] ?? '', text]));
    this.#of(session).set(ANSWERS_FILE, Buffer.from(JSON.stringify(answers)));
  }

  readonly port: SessionFilesPort = {
    createFolders: nothing,
    startCheck: nothing,
    createCheckArtifacts: nothing,
    deleteCheck: nothing,
    copyArtifacts: (source, target) => {
      for (const [name, content] of this.#of(source)) this.#of(target).set(name, content);
      return Promise.resolve();
    },
    deleteArtifacts: (session) => {
      this.#written.delete(session);
      return Promise.resolve();
    },
    writeAttachment: ({ session, name, content }) => {
      this.#of(session).set(name, Buffer.from(content));
      return Promise.resolve();
    },
    removeAttachment: (session, name) => {
      this.#of(session).delete(name);
      return Promise.resolve();
    },
    readArtifact: async ({ session, path, offset, size }) => {
      await Promise.resolve();
      const whole = this.#of(session).get(path);
      if (whole === undefined) throw new NoSuchArtifactError(`There is no ${path}`);
      return { version: '1', content: whole.subarray(offset, offset + size), is_last: offset + size >= whole.length };
    },
  };
}
