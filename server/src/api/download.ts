import { ReadableStream } from 'node:stream/web';
import type { Context } from 'hono';
import type { Log } from '../core/log.ts';

const withCharset = (type: string): string =>
  type.startsWith('text/') && !type.toLowerCase().includes('charset=') ? `${type}; charset=utf-8` : type;

async function* watched(content: AsyncIterable<Uint8Array>, path: string, log: Log): AsyncGenerator<Uint8Array> {
  try {
    yield* content;
  } catch (error) {
    log.error(`The download of ${path} broke off`, error);
    throw error;
  }
}

export function download(c: Context, type: string, content: AsyncIterable<Uint8Array>, log: Log): Response {
  const headers = { 'Content-Type': withCharset(type), 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff' };
  return c.body(ReadableStream.from(watched(content, c.req.path, log)) as globalThis.ReadableStream, 200, headers);
}
