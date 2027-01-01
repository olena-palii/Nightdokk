import path from 'node:path';
import { expect, it } from 'vitest';
import { addCounts, type Run } from '../core/runs.ts';
import { create } from '../core/model.ts';
import type { RunQueue } from '../core/queueHolds.ts';
import { QueueHold } from '../core/starts.ts';
import type { TokenCounts } from '../core/usage.ts';
import { Database } from '../database/database.ts';
import { SqliteEventRepository } from '../database/events.ts';
import { inserted, sql } from '../database/sql.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { storedApi } from '../test/storedApi.ts';
import { aRun, aStep, type StoredRuns, storedRuns } from '../test/storedRuns.ts';
import { anotherSession, emptyDatabase } from '../test/storedSession.ts';

const counts = (input: number, output: number): TokenCounts => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_tokens: 0,
  cache_write_tokens: 0,
});

const use = ({ database }: StoredRuns, session: number, model: string | null, used: TokenCounts): number =>
  database.run(
    sql`INSERT INTO token_usage ${inserted({ session_id: idOf(session), provider: 'codex', model, ...used, recorded_at: NOW })}`,
  );

function askOf({ database, sessions }: StoredRuns, number: number): number {
  const payload = { prompt: `Question ${String(number)}` };
  const { id } = new SqliteEventRepository(database).appendEvent(idOf(number), { kind: 'input_requested', payload }, NOW);
  sessions.updateSession({ ...sessions.getSession(idOf(number)), state: 'waiting_input', question_id: id });
  return id;
}

const listerOf = ({ database }: StoredRuns) => {
  const { ask } = storedApi(database);
  return async (query = ''): Promise<Run[]> => {
    const { status, body } = await ask(`/api/runs${query}`);
    expect(status).toBe(200);
    return body as Run[];
  };
};

const idsOf = (runs: readonly Run[]): string[] => runs.map(({ id }) => id);

it('every session and workflow run is returned with its usage', async () => {
  const stored = storedRuns(2);
  for (const step of [aStep(3, 2), aStep(4, 2)]) stored.sessions.createSession(step);
  use(stored, 1, null, counts(7, 4));
  use(stored, 3, 'opus', counts(5, 1));
  use(stored, 4, 'opus', counts(2, 3));

  const runs = await listerOf(stored)();

  expect(runs.map(({ kind, session_ids, usage }) => ({ kind, session_ids, usage }))).toEqual([
    { kind: 'workflow', session_ids: [idOf(3), idOf(4)], usage: counts(7, 4) },
    { kind: 'session', session_ids: [ID], usage: counts(7, 4) },
  ]);
});

it('each run says why it stopped', async () => {
  const stored = storedRuns();
  stored.sessions.createSession(anotherSession(3, { state: 'failed', error_message: 'failed' }));
  stored.runs.createRun(aRun(2, { state: 'failed', failure: { kind: 'step_failed', step_id: 'implement' } }));

  const reasons = Object.fromEntries((await listerOf(stored)()).map(({ id, reason }) => [id, reason]));

  expect(reasons).toEqual({
    [ID]: null,
    [idOf(2)]: { kind: 'step_failed', step_id: 'implement' },
    [idOf(3)]: { kind: 'session_failed', error: 'failed' },
  });
});

it('one run is found by its id and steps are not runs', async () => {
  const stored = storedRuns(2);
  stored.sessions.createSession(aStep(3, 2));
  const { ask } = storedApi(stored.database);
  const list = listerOf(stored);

  expect(await ask(`/api/runs/${idOf(2)}`)).toEqual({ status: 200, body: (await list())[0] });
  expect(await ask(`/api/runs/${idOf(3)}`)).toEqual({ status: 404, body: { detail: `Run not found: ${idOf(3)}` } });
  expect((await ask('/api/runs/nothing')).status).toBe(422);
  expect(idsOf(await list(`?project_id=${ID}`))).toEqual([idOf(2), ID]);
  expect(await list(`?project_id=${idOf(8)}`)).toEqual([]);
});

it('only runs with a question you can still answer are listed as asking', async () => {
  const stored = storedRuns(2, 3);
  for (const session of [anotherSession(4), anotherSession(5), aStep(6, 2)]) stored.sessions.createSession(session);
  for (const number of [4, 5, 6]) askOf(stored, number);
  stored.sessions.updateSession({ ...stored.sessions.getSession(idOf(5)), archived_at: NOW });
  const list = listerOf(stored);

  for (const yes of ['true', '1', 'Yes']) expect(idsOf(await list(`?asking=${yes}`))).toEqual([idOf(4), idOf(2)]);
  expect(await list('?asking=true&kind=session')).toMatchObject([{ id: idOf(4), question: { prompt: 'Question 4' } }]);
  for (const no of ['', '?asking=false', '?asking=off']) expect(await list(no)).toHaveLength(5);
});

it('runs come in pages newest first', async () => {
  const stored = storedRuns(2, 4);
  for (const number of [3, 5]) stored.sessions.createSession(anotherSession(number));
  const { ask } = storedApi(stored.database);
  const list = listerOf(stored);

  expect(idsOf(await list('?limit=2'))).toEqual([idOf(5), idOf(4)]);
  expect(idsOf(await list(`?limit=2&before=${idOf(4)}`))).toEqual([idOf(3), idOf(2)]);
  expect(idsOf(await list(`?limit=2&before=${idOf(2)}`))).toEqual([ID]);
  expect(await ask(`/api/runs?before=${idOf(9)}`)).toEqual({ status: 404, body: { detail: `Run not found: ${idOf(9)}` } });
});

it('a page has 50 runs unless it asks for another number', async () => {
  const stored = storedRuns(...Array.from({ length: 51 }, (_, index) => index + 2));
  const list = listerOf(stored);

  expect(await list()).toHaveLength(50);
  expect(await list('?limit=500')).toHaveLength(52);
});

it.each(['limit=0', 'limit=501', 'limit=many', 'kind=other', 'asking=maybe', 'before=first', 'project_id='])(
  'a list with %s is refused',
  async (query) => {
    expect((await storedApi(storedRuns().database).ask(`/api/runs?${query}`)).status).toBe(422);
  },
);

it('runs can be listed by kind', async () => {
  const stored = storedRuns(2, 3);
  const list = listerOf(stored);

  expect(idsOf(await list('?kind=workflow&limit=1'))).toEqual([idOf(3)]);
  expect(idsOf(await list('?kind=session'))).toEqual([ID]);
});

it('workflow history stays listed after a restart', async () => {
  const stored = storedRuns(2);
  const before = await listerOf(stored)();
  const [file] = stored.database.all(sql`SELECT file FROM pragma_database_list WHERE name = 'main'`).map((row) => String(row.file));

  const again = new Database(path.resolve(file ?? ''));
  const after = await listerOf({ ...stored, database: again })();
  const one = await storedApi(again).ask(`/api/runs/${idOf(2)}`);
  again.close();

  expect(idsOf(after)).toEqual([idOf(2), ID]);
  expect(after).toEqual(before);
  expect(one).toEqual({ status: 200, body: before[0] });
});

it('a run carries the tags its session was started with', async () => {
  const stored = storedRuns();
  stored.sessions.createSession(anotherSession(2), ['b', 'a']);

  expect((await listerOf(stored)())[0]?.tags).toEqual(['a', 'b']);
});

it('a question whose event was pruned still lists the run', async () => {
  const stored = storedRuns(2);
  stored.sessions.createSession(aStep(3, 2));
  const question = askOf(stored, 3);
  stored.database.run(sql`DELETE FROM events`);

  const [run] = await listerOf(stored)();

  expect(run?.question).toEqual({ session_id: idOf(3), id: question, prompt: 'This question is no longer available.' });
});

it('each step of a run lists its models and tokens', async () => {
  const stored = storedRuns(2);
  for (const step of [aStep(3, 2), aStep(4, 2)]) stored.sessions.createSession(step);
  use(stored, 3, 'opus', counts(5, 1));
  use(stored, 3, 'haiku', counts(2, 3));

  const { body } = await storedApi(stored.database).ask(`/api/runs/${idOf(2)}`);

  const first = addCounts([counts(5, 1), counts(2, 3)]);
  expect(body).toMatchObject({
    steps: [
      { session_id: idOf(3), models: ['haiku', 'opus'], usage: first },
      { session_id: idOf(4), models: [], usage: counts(0, 0) },
    ],
    usage: first,
  });
});

it('the queue shows what holds it on each computer that answers', async () => {
  const { database } = storedRuns();
  const { ask, queueHolds, world } = storedApi(database);
  const second = { id: idOf(2), name: 'second', transport: 'local', capabilities_json: '["cpu"]', status: 'online', created_at: NOW };
  database.run(sql`INSERT INTO nodes ${inserted(second)}`);
  const holdOf = (message: string) => create(QueueHold, { kind: 'disk_full', message });
  queueHolds.mockImplementation((nodeId) => (nodeId === ID ? [holdOf('first')] : [holdOf('second'), holdOf('third')]));

  const shown = async () => ((await ask('/api/queue')).body as RunQueue).holds;

  const known = { kind: 'disk_full', provider: null, until: null };
  expect(await shown()).toEqual(['first', 'second', 'third'].map((message) => ({ ...known, message })));
  world.down.add(idOf(2));
  expect(await shown()).toEqual([{ ...known, message: 'first' }]);
});

it('an empty database has no runs and nothing that holds the queue', async () => {
  const { ask } = storedApi(emptyDatabase());

  expect((await ask('/api/runs')).body).toEqual([]);
  expect((await ask('/api/queue')).body).toEqual({ holds: [] });
});
