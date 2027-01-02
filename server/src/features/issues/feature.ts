import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { newRoutes } from '../../api/app.ts';
import { answer, INVALID_INPUT, jsonBody, named, operation } from '../../api/describe.ts';
import { httpErrors } from '../../api/errors.ts';
import { NotFoundError } from '../../core/errors.ts';
import { Id } from '../../core/ids.ts';
import { Decision, Issue, NewIssue } from './models.ts';
import type { IssueService } from './service.ts';

named('NewIssue', NewIssue);
named('Decision-Input', Decision);
const DecisionAnswer = named('Decision-Output', z.strictObject(Decision.unwrap().shape));
const IssueAnswer = named('Issue', z.strictObject({ ...Issue.unwrap().shape, decision: DecisionAnswer.nullable() }));

const ofRun = z.object({ run_id: Id });

const listIssues = createRoute({
  ...operation({ name: 'list_issues', method: 'get', path: '/api/runs/{run_id}/issues' }),
  request: { params: ofRun },
  responses: { 200: answer(z.array(IssueAnswer)), ...INVALID_INPUT },
});

const addIssue = createRoute({
  ...operation({ name: 'add_issue', method: 'post', path: '/api/runs/{run_id}/issues' }),
  request: { params: ofRun, body: jsonBody(NewIssue) },
  responses: { 201: answer(IssueAnswer), ...INVALID_INPUT },
});

const setDecision = createRoute({
  ...operation({ name: 'set_decision', method: 'put', path: '/api/issues/{issue_id}/decision' }),
  request: { params: z.object({ issue_id: Id }), body: jsonBody(Decision) },
  responses: { 200: answer(IssueAnswer), ...INVALID_INPUT },
});

const orMissing = <T>(work: () => T): Promise<T> => httpErrors([[NotFoundError, 404]], work);

export function issueRoutes(issues: IssueService): OpenAPIHono {
  const routes = newRoutes();
  routes.openapi(listIssues, async (c) => c.json(await orMissing(() => issues.listForRun(c.req.valid('param').run_id)), 200));
  routes.openapi(addIssue, async (c) =>
    c.json(await orMissing(() => issues.addByUser(c.req.valid('param').run_id, c.req.valid('json'))), 201),
  );
  routes.openapi(setDecision, async (c) =>
    c.json(await orMissing(() => issues.decide(c.req.valid('param').issue_id, c.req.valid('json'))), 200),
  );
  return routes;
}
