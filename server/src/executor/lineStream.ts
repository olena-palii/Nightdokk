import type { CallOptions } from './connection.ts';

const MOST_WAITING = 4 * 1024 * 1024;
const FEW_WAITING = MOST_WAITING / 2;

const sizeOf = (line: string): number => line.length + 1;

class WaitingLines {
  #arrived: string[] = [];
  #nextLast: string[] = [];
  #size = 0;
  #end: { error?: unknown } | null = null;
  #change = Promise.withResolvers<undefined>();
  #room: PromiseWithResolvers<undefined> | null = null;

  add(line: string): Promise<undefined> | undefined {
    if (this.#end !== null) return undefined;
    this.#arrived.push(line);
    this.#size += sizeOf(line);
    this.#change.resolve(undefined);
    if (this.#size <= MOST_WAITING) return undefined;
    this.#room ??= Promise.withResolvers();
    return this.#room.promise;
  }

  end(end: { error?: unknown }): void {
    this.#end ??= end;
    this.#change.resolve(undefined);
  }

  drop(error: unknown): void {
    this.#arrived = [];
    this.#nextLast = [];
    this.#end = { error };
    this.#change.resolve(undefined);
  }

  async next(): Promise<string | null> {
    for (;;) {
      const line = this.#take();
      if (line !== undefined) return line;
      if (this.#end !== null) {
        if ('error' in this.#end) throw this.#end.error;
        return null;
      }
      this.#change = Promise.withResolvers();
      await this.#change.promise;
    }
  }

  #take(): string | undefined {
    if (this.#nextLast.length === 0) {
      this.#nextLast = this.#arrived.reverse();
      this.#arrived = [];
    }
    const line = this.#nextLast.pop();
    if (line === undefined) return undefined;
    this.#size -= sizeOf(line);
    if (this.#size <= FEW_WAITING) {
      this.#room?.resolve(undefined);
      this.#room = null;
    }
    return line;
  }
}

export async function* linesOf(
  ask: (options: Required<CallOptions>) => Promise<unknown>,
  signal?: AbortSignal,
): AsyncGenerator<string, void, undefined> {
  signal?.throwIfAborted();
  const waiting = new WaitingLines();
  const reading = new AbortController();
  const stop = (): void => {
    waiting.drop(signal?.reason);
    reading.abort();
  };
  signal?.addEventListener('abort', stop, { once: true });
  const answer = ask({ onLine: (line) => waiting.add(line), signal: reading.signal });
  answer.then(
    () => waiting.end({}),
    (error: unknown) => waiting.end({ error }),
  );
  try {
    for (let line = await waiting.next(); line !== null; line = await waiting.next()) yield line;
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
    await answer;
  }
}
