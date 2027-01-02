import type { Context } from 'hono';
import type { Log } from '../core/log.ts';

const withCharset = (type: string): string =>
  type.startsWith('text/') && !type.toLowerCase().includes('charset=') ? `${type}; charset=utf-8` : type;

export async function download(c: Context, type: string, content: AsyncIterable<Uint8Array>, log: Log): Promise<Response> {
  const headers = new Headers({
    'Content-Type': withCharset(type),
    'Content-Disposition': 'attachment',
    'X-Content-Type-Options': 'nosniff',
  });
  const pieces = content[Symbol.asyncIterator]();
  let first: IteratorResult<Uint8Array> | null = await pieces.next();
  const brokeOff = (error: unknown): never => {
    log.error(`The download of ${c.req.path} broke off`, error);
    throw error;
  };
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const piece = first ?? (await pieces.next().catch(brokeOff));
        first = null;
        if (piece.done === true) controller.close();
        else controller.enqueue(piece.value);
      },
      async cancel() {
        await pieces.return?.();
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(body, { headers });
}
