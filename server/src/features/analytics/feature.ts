import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { newRoutes } from '../../api/app.ts';
import { answer, INVALID_INPUT, named, operation, orNull } from '../../api/describe.ts';
import { Id } from '../../core/ids.ts';
import type { AnalyticsService } from './service.ts';

const TagAnalytics = named(
  'TagAnalytics',
  z.object({
    tag: z.string(),
    session_count: z.int(),
    completion_rate: z.number().nullable(),
    median_duration_seconds: z.number().nullable(),
    median_input_tokens: z.number().nullable(),
    median_output_tokens: z.number().nullable(),
    total_input_tokens: z.int(),
    total_output_tokens: z.int(),
    snapshot_ids: z.array(Id),
  }),
);

const tagAnalytics = createRoute({
  ...operation({ name: 'tag_analytics', method: 'get', path: '/api/analytics/tags' }),
  request: { query: z.object({ tags: orNull(z.string()).optional() }) },
  responses: { 200: answer(z.union([z.array(z.string()), z.array(TagAnalytics)])), ...INVALID_INPUT },
});

export function analyticsRoutes(analytics: AnalyticsService): OpenAPIHono {
  const routes = newRoutes();
  routes.openapi(tagAnalytics, (c) => {
    const { tags = null } = c.req.valid('query');
    if (tags === null) return c.json(analytics.listTags(), 200);
    return c.json(analytics.compare(tags.split(',').filter((tag) => tag !== '')), 200);
  });
  return routes;
}
