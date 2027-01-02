import { Buffer } from 'node:buffer';
import type { Readable, Writable } from 'node:stream';
import { ExecutorError, notResponding } from './executorError.ts';
import { lineSplitter } from './lineSplitter.ts';
import { type FromExecutor, type Methods, readMessage, readResult } from './messageChecks.ts';
import { type components, MAX_LINE_BYTES } from './messages.ts';

type Schemas = components['schemas'];

export interface CallOptions {
  onLine?: (line: string) => unknown;
  signal?: AbortSignal;
}

interface Waiting {
  succeed: (result: unknown) => void;
  fail: (reason: unknown) => void;
  onLine: (line: string) => unknown;
  pieces: string[];
  lines: number;
  holds: number;
  brokenBy?: { error: unknown };
}

export class Connection {
  readonly hello: Promise<Schemas['Hello']>;
  readonly ended: Promise<ExecutorError>;
  readonly #input: Readable;
  readonly #output: Writable;
  readonly #waiting = new Map<number, Waiting>();
  readonly #greeting = Promise.withResolvers<Schemas['Hello']>();
  readonly #ending = Promise.withResolvers<ExecutorError>();
  #isGreeted = false;
  #nextId = 0;
  #ended: ExecutorError | null = null;

  constructor(input: Readable, output: Writable) {
    this.#input = input;
    this.#output = output;
    this.hello = this.#greeting.promise;
    this.hello.catch(() => undefined);
    this.ended = this.#ending.promise;
    const split = lineSplitter(MAX_LINE_BYTES, (line) => {
      if (this.#ended === null) this.#receive(readMessage(line));
    });
    input.on('data', (chunk: Buffer) => {
      try {
        split(chunk);
      } catch (error) {
        this.end(error);
      }
    });
    for (const stream of [input, output]) stream.on('error', (error) => this.end(error));
    for (const event of ['end', 'close']) input.on(event, () => this.end(new Error('The executor has ended')));
  }

  get isOpen(): boolean {
    return this.#ended === null;
  }

  async call<M extends keyof Methods>(
    method: M,
    params: Methods[M]['params'],
    { onLine = () => undefined, signal }: CallOptions = {},
  ): Promise<Methods[M]['result']> {
    signal?.throwIfAborted();
    if (this.#ended !== null) throw this.#ended;
    const id = this.#nextId++;
    const line = JSON.stringify({ id, method, params } satisfies Schemas['RequestMessage']);
    if (Buffer.byteLength(line) > MAX_LINE_BYTES) {
      throw new ExecutorError({ kind: 'invalid_request', message: 'The request is too long', problem: null });
    }
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.#waiting.set(id, { succeed: resolve, fail: reject, onLine, pieces: [], lines: 0, holds: 0 });
    const cancel = (): void => this.#cancel(id);
    signal?.addEventListener('abort', cancel, { once: true });
    this.#output.write(`${line}\n`);
    try {
      return this.#checked(method, await promise);
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  end(cause: unknown): void {
    if (this.#ended !== null) return;
    this.#ended = notResponding(cause);
    this.#ending.resolve(this.#ended);
    this.#greeting.reject(this.#ended);
    for (const { fail } of this.#waiting.values()) fail(this.#ended);
    this.#waiting.clear();
    this.#output.destroy();
    this.#input.destroy();
  }

  #checked<M extends keyof Methods>(method: M, result: unknown): Methods[M]['result'] {
    try {
      return readResult(method, result);
    } catch (error) {
      this.end(error);
      throw notResponding(error);
    }
  }

  #cancel(id: number): void {
    this.#tell(id, { cancel: id });
  }

  #tell(id: number, message: Schemas['CancelMessage'] | Schemas['PauseMessage'] | Schemas['ResumeMessage']): void {
    if (this.#ended !== null || !this.#waiting.has(id)) return;
    this.#output.write(`${JSON.stringify(message)}\n`);
  }

  #receive(message: FromExecutor): void {
    if ('hello' in message) {
      if (this.#isGreeted) throw new Error('The executor greeted twice');
      this.#isGreeted = true;
      this.#greeting.resolve(message.hello);
      return;
    }
    const waiting = this.#waiting.get(message.id);
    if (!this.#isGreeted || waiting === undefined) throw new Error('The executor answered what nobody asked');
    if ('line' in message) {
      this.#receivePiece(message.id, waiting, message.line);
      return;
    }
    this.#waiting.delete(message.id);
    if (waiting.brokenBy !== undefined) waiting.fail(waiting.brokenBy.error);
    else if ('error' in message) waiting.fail(new ExecutorError(message.error));
    else waiting.succeed(message.result);
  }

  #receivePiece(id: number, waiting: Waiting, piece: Schemas['LinePiece']): void {
    if (piece.index !== waiting.lines) throw new Error(`Line ${String(waiting.lines)} is missing`);
    waiting.pieces.push(piece.text);
    if (!piece.is_last) return;
    const line = waiting.pieces.join('');
    waiting.pieces = [];
    waiting.lines += 1;
    if (waiting.brokenBy !== undefined) return;
    try {
      const room = waiting.onLine(line);
      if (room instanceof Promise) void this.#pauseUntil(id, waiting, room);
    } catch (error) {
      this.#break(id, waiting, error);
    }
  }

  async #pauseUntil(id: number, waiting: Waiting, room: Promise<unknown>): Promise<void> {
    waiting.holds += 1;
    if (waiting.holds === 1) this.#tell(id, { pause: id });
    try {
      await room;
    } catch (error) {
      this.#break(id, waiting, error);
    }
    waiting.holds -= 1;
    if (waiting.holds === 0) this.#tell(id, { resume: id });
  }

  #break(id: number, waiting: Waiting, error: unknown): void {
    waiting.brokenBy ??= { error };
    this.#cancel(id);
  }
}
