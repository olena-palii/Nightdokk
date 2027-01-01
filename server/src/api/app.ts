import { isUtf8 } from 'node:buffer';
import { OpenAPIHono } from '@hono/zod-openapi';
import type { HonoRequest } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Log } from '../core/log.ts';
import { answerError, refuseInvalidInput } from './errors.ts';
import { guardEndpoints } from './visitors.ts';

const JSON_TYPE = /^application\/([\w.-]+\+)?json/i;

async function checkIsText(request: HonoRequest): Promise<void> {
  const body = await request.arrayBuffer().catch(() => null);
  if (body === null || !isUtf8(body)) throw new HTTPException(400, { message: 'There was an error parsing the body' });
}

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
  guardEndpoints(app, routes);
  app.use(async (c, next) => {
    if (JSON_TYPE.test(c.req.header('content-type') ?? '')) await checkIsText(c.req);
    await next();
  });
  for (const part of routes) app.route('/', part);
  app.notFound((c) => c.json({ detail: 'Not Found' }, 404));
  app.onError(answerError(log));
  return app;
}
