import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { newRoutes } from '../../api/app.ts';
import { answer, INVALID_INPUT, jsonBody, named, operation } from '../../api/describe.ts';
import { httpErrors } from '../../api/errors.ts';
import { InvalidValueError } from '../../core/errors.ts';
import { Id } from '../../core/ids.ts';
import { CommitSha } from '../../core/project.ts';
import type { RequestAnswers } from './requestAnswers.ts';

const AboutCommit = named('AboutCommit', z.strictObject({ commit: CommitSha }));

const aboutCommit = <const O extends ReturnType<typeof operation>>(described: O) =>
  createRoute({
    ...described,
    request: { params: z.object({ run_id: Id }), body: jsonBody(AboutCommit) },
    responses: { 200: answer(AboutCommit), ...INVALID_INPUT },
  });

const skip = operation({ name: 'continue_without_checks', method: 'post', path: '/api/runs/{run_id}/checks/skip' });
const again = operation({ name: 'check_again', method: 'post', path: '/api/runs/{run_id}/checks/again' });
const merge = operation({ name: 'approve_and_merge', method: 'post', path: '/api/runs/{run_id}/merge' });
const fix = operation({ name: 'fix_conflict', method: 'post', path: '/api/runs/{run_id}/conflict/fix' });

const ROUTES = [
  { route: aboutCommit(skip), does: 'continueWithoutChecks' },
  { route: aboutCommit(again), does: 'checkAgain' },
  { route: aboutCommit(merge), does: 'approve' },
  { route: aboutCommit(fix), does: 'fixConflict' },
] as const;

export function requestAnswerRoutes(answers: Pick<RequestAnswers, (typeof ROUTES)[number]['does']>): OpenAPIHono {
  const routes = newRoutes();
  for (const { route, does } of ROUTES) {
    routes.openapi(route, async (c) => {
      const { run_id } = c.req.valid('param');
      const body = c.req.valid('json');
      await httpErrors([[InvalidValueError, 409]], () => answers[does](run_id, body.commit));
      return c.json(body, 200);
    });
  }
  return routes;
}
