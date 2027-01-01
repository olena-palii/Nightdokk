import fs from 'node:fs/promises';
import path from 'node:path';
import type { Session } from '../core/session.ts';
import {
  flush,
  logFilesIn,
  type LogFiles,
  O_APPEND,
  O_CREAT,
  O_RDONLY,
  O_WRONLY,
  removeHalfLine,
  removeIfThere,
  sizeOf,
  withExpectedErrors,
  withFile,
  writeFlushed,
  writeMarker,
} from './logFiles.ts';

const LINE_END = 0x0a;
const NEW_LINE = Buffer.from('\n');

export type ReadTo = Pick<Session, 'container_id' | 'stream_line_offset'>;

interface Tail {
  readonly start: number;
  readonly bytes: Buffer;
}

interface Memory {
  readonly marked: number | null;
  readonly tailFrom: number;
  readonly replay: Tail | null;
}

interface Place {
  readonly start: number;
  readonly added: Uint8Array;
  readonly size: number;
  readonly memory: Memory;
}

const NOTHING_MARKED: Memory = { marked: null, tailFrom: 0, replay: null };

function withoutLineEnd(line: Uint8Array): Uint8Array {
  let end = line.length;
  while (end > 0 && line[end - 1] === LINE_END) end -= 1;
  return line.subarray(0, end);
}

function findLine({ start, bytes }: Tail, raw: Uint8Array): { start: number; rest: Tail } | null {
  const wanted = withoutLineEnd(raw);
  let from = 0;
  while (from < bytes.length) {
    const lineEnd = bytes.indexOf(LINE_END, from);
    const to = lineEnd === -1 ? bytes.length : lineEnd + 1;
    if (Buffer.compare(withoutLineEnd(bytes.subarray(from, to)), wanted) === 0) {
      return { start: start + from, rest: { start: start + to, bytes: bytes.subarray(to) } };
    }
    from = to;
  }
  return null;
}

async function readFrom(file: string, start: number): Promise<Tail> {
  const length = Math.max(0, ((await sizeOf(file)) ?? 0) - start);
  if (length === 0) return { start, bytes: Buffer.alloc(0) };
  return withFile(file, O_RDONLY, async (handle) => {
    const chunks: Buffer[] = [];
    for await (const chunk of handle.createReadStream({ start, autoClose: false })) chunks.push(chunk as Buffer);
    return { start, bytes: Buffer.concat(chunks) };
  });
}

export class SavedLog {
  readonly #files: LogFiles;
  #memory: Memory | null = null;

  constructor(folder: string) {
    this.#files = logFilesIn(folder);
  }

  open(session: ReadTo): Promise<void> {
    return withExpectedErrors(async () => {
      this.#memory = null;
      const marker = await removeHalfLine(this.#files);
      if (marker?.container_id === session.container_id && marker.stream_line_offset === session.stream_line_offset) {
        const replay = await readFrom(this.#files.stream, marker.tail_from);
        this.#memory = { marked: marker.stream_line_offset, tailFrom: marker.tail_from, replay };
      } else {
        if (marker !== null) await removeIfThere(this.#files.marker);
        this.#memory = NOTHING_MARKED;
      }
    });
  }

  size(): Promise<number> {
    return withExpectedErrors(async () => (await sizeOf(this.#files.stream)) ?? 0);
  }

  growsBy(raw: Uint8Array, session: ReadTo): Promise<number> {
    return withExpectedErrors(async () => (await this.#place(raw, session)).added.length);
  }

  save(raw: Uint8Array, session: ReadTo): Promise<number> {
    return withExpectedErrors(async () => {
      const place = await this.#place(raw, session);
      this.#memory = null;
      if (place.added.length > 0) {
        if (place.size === 0) await this.#createLog();
        await this.#announce(session, place);
        await this.#append(place.added);
      }
      this.#memory = place.memory;
      return place.start;
    });
  }

  async #place(raw: Uint8Array, session: ReadTo): Promise<Place> {
    if (this.#memory === null) throw new Error('The saved log has to be opened first, and again after a failed write');
    const marked = session.stream_line_offset;
    const size = await this.size();
    const { tailFrom, replay } = this.#memory.marked === marked ? this.#memory : { tailFrom: size, replay: null };
    const found = replay && findLine(replay, raw);
    if (found) return { start: found.start, added: Buffer.alloc(0), size, memory: { marked, tailFrom, replay: found.rest } };
    const added = (await this.#endsWithinALine(size)) ? Buffer.concat([NEW_LINE, raw]) : raw;
    return { start: size + added.length - raw.length, added, size, memory: { marked, tailFrom, replay: null } };
  }

  async #endsWithinALine(size: number): Promise<boolean> {
    if (size === 0) return false;
    const { bytes } = await readFrom(this.#files.stream, size - 1);
    return bytes.at(-1) !== LINE_END;
  }

  async #createLog(): Promise<void> {
    const { folder, stream } = this.#files;
    await fs.mkdir(folder, { recursive: true });
    await flush(path.dirname(folder));
    await flush(path.dirname(path.dirname(folder)));
    await withFile(stream, O_WRONLY | O_CREAT, () => Promise.resolve());
  }

  #announce({ container_id, stream_line_offset }: ReadTo, { memory, size, added }: Place): Promise<void> {
    const sizes = { tail_from: memory.tailFrom, size_before: size, size_after: size + added.length };
    return writeMarker(this.#files, { container_id, stream_line_offset, ...sizes });
  }

  #append(added: Uint8Array): Promise<void> {
    return writeFlushed(this.#files.stream, O_APPEND, added);
  }
}
