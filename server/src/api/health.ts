import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { newRoutes } from './app.ts';
import { answer, named, operation } from './describe.ts';

const HealthResponse = named(
  'HealthResponse',
  z.object({ status: z.string(), version: z.string(), flags: z.record(z.string(), z.boolean()) }),
);

const getHealth = createRoute({
  ...operation({ name: 'get_health', method: 'get', path: '/api/health' }),
  responses: { 200: answer(HealthResponse) },
});

export function healthRoutes(running: { readonly version: string; readonly flags: Readonly<Record<string, boolean>> }): OpenAPIHono {
  const routes = newRoutes();
  routes.openapi(getHealth, (c) => c.json({ status: 'ok', version: running.version, flags: running.flags }, 200));
  return routes;
}
