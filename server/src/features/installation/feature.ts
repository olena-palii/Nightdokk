import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { newRoutes } from '../../api/app.ts';
import { answer, named, operation, orNull } from '../../api/describe.ts';
import { httpErrors, UNAVAILABLE } from '../../api/errors.ts';
import { UpdateCommandError, VcsError } from '../../core/errors.ts';
import { Time } from '../../core/time.ts';
import { MissingCommitAnswer } from '../updates/feature.ts';
import { type Installations, UpdateRefusedError } from './installations.ts';
import { type Installation, InstallationPhase } from './models.ts';

const LastUpdateAnswer = named(
  'LastUpdate',
  z.object({ finished_at: Time.nullable(), count: z.int(), commits: z.array(MissingCommitAnswer) }),
);

const InstallationAnswer = named(
  'Installation',
  z.object({
    phase: InstallationPhase.default('none'),
    step: z.string().nullable(),
    short_commit: z.string().nullable(),
    problem: z.string().nullable(),
    blocked: z.string().nullable(),
    running_commit: z.string().nullable(),
    start_again: z.boolean().default(false),
    run: z.string().nullable(),
    image_command: z.string().nullable(),
    last_update: orNull(LastUpdateAnswer),
    never_updated: z.boolean().default(false),
  }),
);

const installationStatus = createRoute({
  ...operation({ name: 'installation_status', method: 'get', path: '/api/updates/installation' }),
  responses: { 200: answer(InstallationAnswer) },
});

const installNewestVersion = createRoute({
  ...operation({ name: 'install_newest_version', method: 'post', path: '/api/updates/installation' }),
  responses: { 202: answer(InstallationAnswer) },
});

const UNREADABLE = [[UpdateCommandError, VcsError, ...UNAVAILABLE], 503] as const;
const REFUSED = [UpdateRefusedError, 409] as const;

const shown = ({ last_update, ...rest }: Installation): z.output<typeof InstallationAnswer> => ({
  ...rest,
  last_update: last_update === null ? null : { ...last_update, commits: [...last_update.commits] },
});

export function installationRoutes(installations: Pick<Installations, 'status' | 'start'>): OpenAPIHono {
  const routes = newRoutes();
  routes.openapi(installationStatus, async (c) => c.json(shown(await httpErrors([UNREADABLE], () => installations.status())), 200));
  routes.openapi(installNewestVersion, async (c) =>
    c.json(shown(await httpErrors([REFUSED, UNREADABLE], () => installations.start())), 202),
  );
  return routes;
}
