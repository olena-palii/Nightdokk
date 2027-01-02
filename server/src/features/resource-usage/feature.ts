import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import { newRoutes } from '../../api/app.ts';
import { answer, INVALID_INPUT, named, operation } from '../../api/describe.ts';
import { Id } from '../../core/ids.ts';
import { NAMED_SCHEMAS, RunResources } from './models.ts';
import type { ResourceUsage } from './resourceUsage.ts';

for (const [name, schema] of Object.entries(NAMED_SCHEMAS)) named(name, schema);

const runResources = createRoute({
  ...operation({ name: 'run_resources', method: 'get', path: '/api/runs/{run_id}/resources' }),
  request: { params: z.object({ run_id: Id }) },
  responses: { 200: answer(RunResources), ...INVALID_INPUT },
});

export function resourceUsageRoutes(usage: Pick<ResourceUsage, 'ofRun'>): OpenAPIHono {
  const routes = newRoutes();
  routes.openapi(runResources, async (c) => {
    const resources = await usage.ofRun(c.req.valid('param').run_id);
    if (resources === null) throw new HTTPException(404, { message: 'Run not found' });
    return c.json(resources, 200);
  });
  return routes;
}
