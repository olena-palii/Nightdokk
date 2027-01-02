import type { OpenAPIHono } from '@hono/zod-openapi';
import { createApi } from '../api/app.ts';
import { asJson } from './storedApi.ts';

export function featureApi(routes: OpenAPIHono) {
  const nothing = () => undefined;
  const app = createApi({ startId: 'this start', log: { info: nothing, warning: nothing, error: nothing }, routes: [routes] });
  return async (method: 'GET' | 'POST' | 'PUT', path: string, body?: object): Promise<{ status: number; body: unknown }> => {
    const response = await app.request(path, { method, ...(body === undefined ? {} : asJson(body)) });
    return { status: response.status, body: response.status === 500 ? await response.text() : await response.json() };
  };
}
