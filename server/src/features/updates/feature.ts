import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { newRoutes } from '../../api/app.ts';
import { answer, named, operation } from '../../api/describe.ts';
import { httpErrors } from '../../api/errors.ts';
import type { InstalledFeature } from '../../api/feature.ts';
import { Time } from '../../core/time.ts';
import { ChangeKind, UpdateState, type UpdateStatus } from './models.ts';
import { CheckStoppedError, type UpdateParts, Updates } from './updates.ts';

export const MissingCommitAnswer = named('MissingCommit', z.object({ commit: z.string(), short_commit: z.string(), title: z.string() }));

const UpdateStatusAnswer = named(
  'UpdateStatus',
  z.object({
    state: UpdateState,
    commit: z.string().nullable(),
    short_commit: z.string().nullable(),
    has_local_changes: z.boolean(),
    ahead: z.int(),
    behind: z.int(),
    missing: z.array(MissingCommitAnswer),
    brings: z.array(ChangeKind),
    keeps_running: z.boolean(),
    checked_at: Time.nullable(),
  }),
);

const updateStatus = createRoute({
  ...operation({ name: 'update_status', method: 'get', path: '/api/updates' }),
  responses: { 200: answer(UpdateStatusAnswer) },
});

const checkForUpdates = createRoute({
  ...operation({ name: 'check_for_updates', method: 'post', path: '/api/updates/check' }),
  responses: { 200: answer(UpdateStatusAnswer) },
});

const shown = (status: UpdateStatus): z.output<typeof UpdateStatusAnswer> => ({
  ...status,
  missing: [...status.missing],
  brings: [...status.brings],
});

export function updateRoutes(updates: Pick<Updates, 'status' | 'checkNow'>): OpenAPIHono {
  const routes = newRoutes();
  routes.openapi(updateStatus, (c) => c.json(shown(updates.status()), 200));
  routes.openapi(checkForUpdates, async (c) => {
    const status = await httpErrors([[CheckStoppedError, 503]], () => updates.checkNow());
    return c.json(shown(status), 200);
  });
  return routes;
}

export async function installUpdates(parts: UpdateParts): Promise<InstalledFeature & { readonly updates: Updates }> {
  const updates = await Updates.start(parts);
  return { routes: updateRoutes(updates), jobs: [updates], updates };
}
