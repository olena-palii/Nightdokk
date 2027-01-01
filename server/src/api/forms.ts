import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Busboy, type BusboyFileStream, type BusboyInstance } from '@fastify/busboy';
import { HTTPException } from 'hono/http-exception';

const MAX_FIELD_BYTES = 1024 * 1024;
const MAX_PARTS = 1000;

export interface UploadedFile {
  readonly name: string;
  readonly mime_type: string;
  readonly path: string;
}

export interface ReceivedForm {
  readonly fields: Readonly<Record<string, string>>;
  readonly files: readonly UploadedFile[];
  readonly isTooLarge: boolean;
}

export interface FormLimits {
  readonly filesIn: string;
  readonly maxFileBytes: number;
}

const refused = (message: string): HTTPException => new HTTPException(400, { message });

function parserFor(request: Request): BusboyInstance {
  const type = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data\s*(;|$)/i.test(type)) throw new HTTPException(415, { message: 'Unsupported Media Type' });
  try {
    return new Busboy({
      headers: { 'content-type': type },
      preservePath: true,
      limits: { fieldSize: MAX_FIELD_BYTES, fields: MAX_PARTS, files: MAX_PARTS },
    });
  } catch {
    throw refused('Missing boundary in multipart.');
  }
}

class FormReceiver {
  readonly #folder: string;
  readonly #limits: FormLimits;
  readonly #stop = new AbortController();
  readonly #fields = new Map<string, string>();
  readonly #files: UploadedFile[] = [];
  readonly #writes: Promise<void>[] = [];
  #room: number;
  #problem: Error | null = null;

  constructor(folder: string, limits: FormLimits) {
    this.#folder = folder;
    this.#limits = limits;
    this.#room = limits.maxFileBytes;
  }

  async receive(request: Request): Promise<ReceivedForm> {
    const parser = parserFor(request);
    parser.on('field', (name, value, _nameIsCut, isCut) => {
      if (isCut) this.#fail(refused(`Part exceeded maximum size of ${String(MAX_FIELD_BYTES / 1024)}KB.`));
      this.#fields.set(name, value);
    });
    parser.on('file', (field, content, ...[name, , mimeType]) => this.#take(field, content, { name, mime_type: mimeType }));
    parser.on('fieldsLimit', () => this.#fail(refused(`Too many fields. Maximum number of fields is ${String(MAX_PARTS)}.`)));
    parser.on('filesLimit', () => this.#fail(refused(`Too many files. Maximum number of files is ${String(MAX_PARTS)}.`)));
    try {
      await pipeline(request.body === null ? Readable.from([]) : Readable.fromWeb(request.body), parser, { signal: this.#stop.signal });
    } catch {
      this.#fail(refused('There was an error parsing the body'));
    }
    await Promise.all(this.#writes);
    if (this.#problem !== null) throw this.#problem;
    const filled = [...this.#fields].filter(([, value]) => value !== '');
    return { fields: Object.fromEntries(filled), files: this.#files, isTooLarge: this.#room < 0 };
  }

  #fail(problem: Error): void {
    this.#problem ??= problem;
    this.#stop.abort();
  }

  #take(field: string, content: BusboyFileStream, file: Omit<UploadedFile, 'path'>): void {
    if (field !== this.#limits.filesIn || file.name === '') {
      content.on('error', () => undefined).resume();
      return;
    }
    const target = path.join(this.#folder, String(this.#files.length));
    this.#files.push({ ...file, path: target });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a number in a folder made for this request
    const writing = pipeline(content, (chunks: AsyncIterable<Uint8Array>) => this.#thatFit(chunks), createWriteStream(target), {
      signal: this.#stop.signal,
    });
    this.#writes.push(writing.catch((error: unknown) => this.#fail(error as Error)));
  }

  async *#thatFit(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
    for await (const chunk of chunks) {
      this.#room -= chunk.byteLength;
      if (this.#room >= 0) yield chunk;
    }
  }
}

export async function withForm<T>(request: Request, limits: FormLimits, use: (form: ReceivedForm) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(path.join(tmpdir(), 'nightdokk-upload-'));
  try {
    return await use(await new FormReceiver(folder, limits).receive(request));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
