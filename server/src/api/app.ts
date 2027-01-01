import { isUtf8 } from 'node:buffer';
import { OpenAPIHono } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import type { Log } from '../core/log.ts';
import { answerError, refuseInvalidInput } from './errors.ts';

const JSON_TYPE = /^application\/([\w.-]+\+)?json/i;

export const newRoutes = (): OpenAPIHono => new OpenAPIHono({ defaultHook: refuseInvalidInput });

export interface ApiParts {
  readonly startId: string;
  readonly log: Log;
  readonly routes: readonly OpenAPIHono[];
}

export function createApi({ startId, log, routes }: ApiParts): OpenAPIHono {
  const app = new OpenAPIHono();
  app.use(async (c, next) => {
    await next();
    c.header('x-nightdokk-start', startId);
  });
  app.use(async (c, next) => {
    const isJson = JSON_TYPE.test(c.req.header('content-type') ?? '');
    if (isJson && !isUtf8(await c.req.arrayBuffer())) throw new HTTPException(400, { message: 'There was an error parsing the body' });
    await next();
  });
  for (const part of routes) app.route('/', part);
  app.notFound((c) => c.json({ detail: 'Not Found' }, 404));
  app.onError(answerError(log));
  return app;
}
