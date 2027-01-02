import { expect, it } from 'vitest';
import { later } from '../../core/time.ts';
import { featureApi } from '../../test/featureApi.ts';
import { ID, idOf, NOW } from '../../test/samples.ts';
import { sql } from '../../database/sql.ts';
import { storedRuns } from '../../test/storedRuns.ts';
import { issueRoutes } from './feature.ts';
import type { Issue } from './models.ts';
import { SqliteIssueRepository } from './repository.ts';
import { IssueService } from './service.ts';

const RUN = idOf(2);
const OTHER_RUN = idOf(3);
const ISSUES = `/api/runs/${RUN}/issues`;
const ISSUE = { title: 'Login fails', priority: 'P1', tags: ['auth', ' auth ', 'bug'] };

function world() {
  const clock = { time: NOW, now: () => clock.time };
  const { database } = storedRuns(2, 3);
  const repository = new SqliteIssueRepository(database);
  const ask = featureApi(issueRoutes(new IssueService(repository, clock)));
  const add = async (body: object = ISSUE): Promise<Issue> => {
    const added = await ask('POST', ISSUES, body);
    expect(added.status).toBe(201);
    return added.body as Issue;
  };
  const list = async (): Promise<unknown> => (await ask('GET', ISSUES)).body;
  const decide = (issue: Issue, decision: object) => ask('PUT', `/api/issues/${issue.id}/decision`, decision);
  return { ask, add, list, decide, clock, database, repository };
}

it('an issue added by the user is listed with its source and no decision', async () => {
  const { add, list } = world();
  const issue = await add({ ...ISSUE, process_cause: ' No test ' });
  expect(issue).toEqual({
    id: issue.id,
    run_id: RUN,
    source: 'user',
    found_by: null,
    title: 'Login fails',
    details: '',
    priority: 'P1',
    tags: ['auth', 'bug'],
    decision: null,
    process_cause: 'No test',
    created_at: NOW,
  });
  expect(await list()).toEqual([issue]);
});

it('issues are listed by their time, and those of the same time as they came', async () => {
  const { add, list, clock } = world();
  const second = await add({ title: 'Second', priority: 'P0', tags: ['z', 'a'], details: ' kept as it is ' });
  const third = await add({ title: 'Third', priority: 'P0' });
  clock.time = later(NOW, -1);
  const first = await add({ title: 'First', priority: 'P4' });
  expect([second.tags, second.details, third.tags]).toEqual([['z', 'a'], ' kept as it is ', []]);
  expect(await list()).toEqual([first, second, third]);
});

it('issues of other runs are not listed', async () => {
  const { ask, add } = world();
  await add();
  expect(await ask('GET', `/api/runs/${OTHER_RUN}/issues`)).toEqual({ status: 200, body: [] });
});

it('a decision with its reason and usefulness is kept, for this issue only', async () => {
  const { add, list, decide } = world();
  const issue = await add();
  const other = await add();
  const decided = await decide(issue, { kind: 'deferred', reason: ' Not now ', useful: true });
  const expected = { ...issue, decision: { kind: 'deferred', reason: 'Not now', useful: true } };
  expect(decided).toEqual({ status: 200, body: expected });
  expect(await list()).toEqual([expected, other]);
});

it.each(['fix_now', 'out_of_plan', 'not_a_problem', 'duplicate', 'deferred', 'needs_you'])('the decision %s is accepted', async (kind) => {
  const { add, decide } = world();
  expect((await decide(await add(), { kind, reason: 'Why' })).body).toMatchObject({ decision: { kind } });
});

it.each([
  { kind: 'ignore', reason: 'Why' },
  { kind: 'fix_now', reason: '' },
  { kind: 'fix_now', reason: '  \n ' },
  { kind: 'fix_now', reason: 'a'.repeat(4001) },
  { kind: 'fix_now' },
  { kind: 'fix_now', reason: 'Now', useful: 'yes' },
  { kind: 'fix_now', reason: 'Now', by: 'me' },
])('a wrong decision is refused and keeps the earlier one: %#', async (decision) => {
  const { add, list, decide } = world();
  const first = await decide(await add(), { kind: 'deferred', reason: 'Later', useful: false });
  expect((await decide(first.body as Issue, decision)).status).toBe(422);
  expect(await list()).toEqual([first.body]);
});

it('deciding again replaces the whole decision', async () => {
  const { add, decide } = world();
  const issue = await add();
  await decide(issue, { kind: 'deferred', reason: 'Later', useful: true });
  const again = await decide(issue, { kind: 'fix_now', reason: 'Now' });
  expect(again.body).toEqual({ ...issue, decision: { kind: 'fix_now', reason: 'Now', useful: null } });
});

it('a change that fails in the middle leaves nothing behind', async () => {
  const { add, list, database, repository } = world();
  const issue = await add();
  expect(() => repository.add({ ...issue, id: idOf(50), tags: ['same', 'same'], decision: null })).toThrow('UNIQUE');
  expect(await list()).toEqual([issue]);
  database.run(sql`UPDATE issues SET created_at = 'damaged'`);
  expect(() => repository.setDecision(issue.id, { kind: 'fix_now', reason: 'Now', useful: null })).toThrow('created_at');
  expect(database.get(sql`SELECT decision FROM issues`)).toEqual({ decision: null });
});

it.each([
  { priority: 'P5' },
  { title: '' },
  { title: '   ' },
  { details: 'a'.repeat(4001) },
  { process_cause: ' ' },
  { tags: ['x'.repeat(51)] },
  { tags: Array.from({ length: 21 }, () => 'same') },
  { source: 'check' },
])('a malformed issue is refused: %#', async (wrong) => {
  const { ask, list } = world();
  expect((await ask('POST', ISSUES, { ...ISSUE, ...wrong })).status).toBe(422);
  expect(await list()).toEqual([]);
});

it.each([
  ['an unknown run', idOf(99)],
  ['a session that was started alone', ID],
])('%s has no issues to list, add or decide', async (_, id) => {
  const { ask } = world();
  const noRun = { status: 404, body: { detail: `Run ${id} does not exist` } };
  expect(await ask('GET', `/api/runs/${id}/issues`)).toEqual(noRun);
  expect(await ask('POST', `/api/runs/${id}/issues`, ISSUE)).toEqual(noRun);
  expect(await ask('PUT', `/api/issues/${id}/decision`, { kind: 'fix_now', reason: 'Why' })).toEqual({
    status: 404,
    body: { detail: `Issue ${id} does not exist` },
  });
});
