import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { NodeStates } from '../app/nodes.ts';
import type { RunActions } from '../app/runs.ts';
import { InvalidValueError, NotFoundError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import type { NodeRepositoryPort } from '../core/repositories.ts';
import type { RunQuery } from '../core/run.ts';
import type { Run } from '../core/runs.ts';
import { MAX_TASK } from '../core/runStart.ts';
import { textOf } from '../core/text.ts';
import { newRoutes } from './app.ts';
import {
  answer,
  idWithOrWithoutDashes,
  INVALID_INPUT,
  jsonBody,
  named,
  numberFromText,
  operation,
  orNull,
  yesOrNoFromText,
} from './describe.ts';
import { httpErrors, MISSING_OR_REFUSED, UNAVAILABLE } from './errors.ts';
import { QueueAnswer, RunAnswer } from './runSchemas.ts';

export interface RunParts {
  readonly runs: { listRuns(query: RunQuery): Run[]; getRun(runId: string): Run };
  readonly nodes: Pick<NodeRepositoryPort, 'listNodes'>;
  readonly states: Pick<NodeStates, 'isDown'>;
  readonly actions: Pick<RunActions, 'start' | 'approve' | 'cancel' | 'queueHolds'>;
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

const StartRun = named(
  'StartRun',
  z.strictObject({ task: textOf(1, MAX_TASK), tags: z.array(z.string()).optional(), key: orNull(idWithOrWithoutDashes(Id)).optional() }),
);

const ApproveRun = named('ApproveRun', z.strictObject({ session_id: Id }));

const ofRun = z.object({ run_id: Id });
const ofRunOrItsKey = z.object({ run_id: idWithOrWithoutDashes(Id) });

const listRuns = createRoute({
  ...operation({ name: 'list_runs', method: 'get', path: '/api/runs' }),
  request: { query: WantedRuns },
  responses: { 200: answer(z.array(RunAnswer)), ...INVALID_INPUT },
});

const getRun = createRoute({
  ...operation({ name: 'get_run', method: 'get', path: '/api/runs/{run_id}' }),
  request: { params: ofRunOrItsKey },
  responses: { 200: answer(RunAnswer), ...INVALID_INPUT },
});

const startRun = createRoute({
  ...operation({ name: 'start_run', method: 'post', path: '/api/runs' }),
  request: { body: jsonBody(StartRun) },
  responses: { 201: answer(RunAnswer), ...INVALID_INPUT },
});

const approveRun = createRoute({
  ...operation({ name: 'approve_run', method: 'post', path: '/api/runs/{run_id}/approve' }),
  request: { params: ofRun, body: jsonBody(ApproveRun) },
  responses: { 200: answer(RunAnswer), ...INVALID_INPUT },
});

const cancelRun = createRoute({
  ...operation({ name: 'cancel_run', method: 'post', path: '/api/runs/{run_id}/cancel' }),
  request: { params: ofRun },
  responses: { 200: answer(RunAnswer), ...INVALID_INPUT },
});

const getQueue = createRoute({
  ...operation({ name: 'get_queue', method: 'get', path: '/api/queue' }),
  responses: { 200: answer(QueueAnswer) },
});

export function runRoutes({ runs, nodes, states, actions }: RunParts): OpenAPIHono {
  const routes = newRoutes();

  routes.openapi(listRuns, async (c) => {
    const { project_id = null, before = null, kind = null, limit, asking } = c.req.valid('query');
    return c.json(await httpErrors([[NotFoundError, 404]], () => runs.listRuns({ project_id, before, kind, limit, asking })), 200);
  });

  routes.openapi(getRun, async (c) => {
    const { run_id } = c.req.valid('param');
    return c.json(await httpErrors([[NotFoundError, 404]], () => runs.getRun(run_id)), 200);
  });

  routes.openapi(startRun, async (c) => {
    const { task, tags = [], key = null } = c.req.valid('json');
    const started = await httpErrors(
      [
        [InvalidValueError, 422],
        [NotFoundError, 409],
        [UNAVAILABLE, 503],
      ],
      async () => runs.getRun((await actions.start(task, tags, key)).id),
    );
    return c.json(started, 201);
  });

  routes.openapi(approveRun, async (c) => {
    const { run_id } = c.req.valid('param');
    const { session_id } = c.req.valid('json');
    const approved = await httpErrors([...MISSING_OR_REFUSED, [UNAVAILABLE, 503]], async () => {
      await actions.approve(run_id, session_id);
      return runs.getRun(run_id);
    });
    return c.json(approved, 200);
  });

  routes.openapi(cancelRun, async (c) => {
    const { run_id } = c.req.valid('param');
    const cancelled = await httpErrors(MISSING_OR_REFUSED, async () => {
      if (runs.getRun(run_id).kind === 'session') {
        throw new InvalidValueError('Cancel a single session with POST /api/sessions/{id}/cancel');
      }
      await actions.cancel(run_id);
      return runs.getRun(run_id);
    });
    return c.json(cancelled, 200);
  });

  routes.openapi(getQueue, (c) => {
    const answering = nodes.listNodes().filter(({ id }) => !states.isDown(id));
    return c.json({ holds: answering.flatMap(({ id }) => actions.queueHolds(id)) }, 200);
  });

  return routes;
}
