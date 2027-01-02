import type { Log } from '../core/log.ts';
import type { Session } from '../core/session.ts';

type SaveIfFree = (sessionId: string, error: string) => Promise<Session | null>;

export class FailedStarts {
  readonly #save: SaveIfFree;
  readonly #log: Log;
  readonly #unsaved = new Map<string, string>();

  constructor(save: SaveIfFree, log: Log) {
    this.#save = save;
    this.#log = log;
  }

  noteUnsaved(sessionId: string, error: string, reason: unknown): void {
    this.#unsaved.set(sessionId, error);
    this.#log.error(`The failed start of session ${sessionId} is not saved yet`, reason);
  }

  async saveAgain(): Promise<void> {
    for (const [sessionId, error] of [...this.#unsaved]) {
      try {
        if ((await this.#save(sessionId, error)) !== null) this.#unsaved.delete(sessionId);
      } catch (reason) {
        this.#log.warning(
          `Session ${sessionId} is still not saved as failed: ${reason instanceof Error ? reason.message : String(reason)}`,
        );
      }
    }
  }
}
