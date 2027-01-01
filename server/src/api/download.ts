import type { Context } from 'hono';
import { ExecutorFailedError, NoSuchArtifactError, NotFoundError } from '../core/errors.ts';
import type { Log } from '../core/log.ts';

const withCharset = (type: string): string =>
  type.startsWith('text/') && !type.toLowerCase().includes('charset=') ? `${type}; charset=utf-8` : type;

function unavailable(error: unknown): never {
  if (error instanceof NoSuchArtifactError || error instanceof ExecutorFailedError) {
    throw new NotFoundError('Artifact content unavailable', { cause: error });
  }
  throw error;
}

export async function download(c: Context, type: string, content: AsyncIterable<Uint8Array>, log: Log): Promise<Response> {
  const headers = new Headers({
    'Content-Type': withCharset(type),
    'Content-Disposition': 'attachment',
    'X-Content-Type-Options': 'nosniff',
  });
  const pieces = content[Symbol.asyncIterator]();
  let first: IteratorResult<Uint8Array> | null = await pieces.next().catch(unavailable);
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const piece = first ?? (await pieces.next());
          first = null;
          if (piece.done === true) controller.close();
          else controller.enqueue(piece.value);
        } catch (error) {
          log.error(`The download of ${c.req.path} broke off`, error);
          throw error;
        }
      },
      async cancel() {
        await pieces.return?.();
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(body, { headers });
}
