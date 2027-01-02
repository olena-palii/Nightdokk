import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { NodeStates } from '../app/nodes.ts';
import type { RunActions } from '../app/runs.ts';
import { NotFoundError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import type { NodeRepositoryPort } from '../core/repositories.ts';
import type { RunQuery } from '../core/run.ts';
import type { Run } from '../core/runs.ts';
import { newRoutes } from './app.ts';
import { answer, INVALID_INPUT, numberFromText, operation, orNull, yesOrNoFromText } from './describe.ts';
import { httpErrors } from './errors.ts';
import { QueueAnswer, RunAnswer } from './runSchemas.ts';

export interface RunParts {
  readonly runs: { listRuns(query: RunQuery): Run[]; getRun(runId: string): Run };
  readonly nodes: Pick<NodeRepositoryPort, 'listNodes'>;
  readonly states: Pick<NodeStates, 'isDown'>;
  readonly queue: Pick<RunActions, 'queueHolds'>;
}

const DEFAULT_RUNS = 50;
const MAX_RUNS = 500;

const WantedRuns = z.object({
  project_id: orNull(Id).optional(),
  before: orNull(Id).optional(),
  kind: orNull(z.enum(['session', 'workflow'])).optional(),
  limit: numberFromText(z.int().min(1).max(MAX_RUNS)).default(DEFAULT_RUNS),
  asking: yesOrNoFromText(z.boolean()).default(false),
});

const listRuns = createRoute({
  ...operation({ name: 'list_runs', method: 'get', path: '/api/runs' }),
  request: { query: WantedRuns },
  responses: { 200: answer(z.array(RunAnswer)), ...INVALID_INPUT },
});

const getRun = createRoute({
  ...operation({ name: 'get_run', method: 'get', path: '/api/runs/{run_id}' }),
  request: { params: z.object({ run_id: Id }) },
  responses: { 200: answer(RunAnswer), ...INVALID_INPUT },
});

const getQueue = createRoute({
  ...operation({ name: 'get_queue', method: 'get', path: '/api/queue' }),
  responses: { 200: answer(QueueAnswer) },
});

export function runRoutes({ runs, nodes, states, queue }: RunParts): OpenAPIHono {
  const routes = newRoutes();

  routes.openapi(listRuns, async (c) => {
    const { project_id = null, before = null, kind = null, limit, asking } = c.req.valid('query');
    return c.json(await httpErrors([[NotFoundError, 404]], () => runs.listRuns({ project_id, before, kind, limit, asking })), 200);
  });

  routes.openapi(getRun, async (c) => {
    const { run_id } = c.req.valid('param');
    return c.json(await httpErrors([[NotFoundError, 404]], () => runs.getRun(run_id)), 200);
  });

  routes.openapi(getQueue, (c) => {
    const answering = nodes.listNodes().filter(({ id }) => !states.isDown(id));
    return c.json({ holds: answering.flatMap(({ id }) => queue.queueHolds(id)) }, 200);
  });

  return routes;
}
