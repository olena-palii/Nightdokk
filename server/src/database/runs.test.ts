import { expect, it } from 'vitest';
import { NotFoundError } from '../core/errors.ts';
import type { RunQuery } from '../core/run.ts';
import { buildRuns } from '../core/runs.ts';
import { later } from '../core/time.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { aRun, aStep, type StoredRuns, storedRuns } from '../test/storedRuns.ts';
import { anotherSession } from '../test/storedSession.ts';
import { SqliteEventRepository } from './events.ts';
import { SqliteRunRepository } from './runs.ts';
import { inserted, sql } from './sql.ts';

const ONE = '1'.repeat(40);
const TWO = '2'.repeat(40);
const EVERYTHING: RunQuery = { limit: 50, project_id: null, before: null, kind: null, asking: false };

function listed({ database }: StoredRuns, query: Partial<RunQuery> = {}): string[] {
  return buildRuns(new SqliteRunRepository(database).listRunRecords({ ...EVERYTHING, ...query })).map(({ id }) => id);
}

function recordsOf({ database }: StoredRuns, number: number) {
  return new SqliteRunRepository(database).getRunRecords(idOf(number));
}

function ask({ database, sessions }: StoredRuns, number: number, prompt: string): void {
  const question = new SqliteEventRepository(database).appendEvent(idOf(number), { kind: 'input_requested', payload: { prompt } }, NOW);
  sessions.updateSession({ ...sessions.getSession(idOf(number)), state: 'waiting_input', question_id: question.id });
}

function addUsage({ database }: StoredRuns, number: number, model: string | null): void {
  const counts = { input_tokens: 1, output_tokens: 20, cache_read_tokens: 300, cache_write_tokens: 4000 };
  database.run(
    sql`INSERT INTO token_usage ${inserted({ session_id: idOf(number), provider: 'codex', model, ...counts, recorded_at: NOW })}`,
  );
}

it('runs come in pages newest first', () => {
  const stored = storedRuns(4, 2);
  const late = '00000000-0000-0000-0000-000000000000';
  stored.runs.createRun(aRun(7, { id: late }));
  for (const number of [6, 3]) stored.sessions.createSession(anotherSession(number));
  stored.sessions.createSession(anotherSession(5, { created_at: later(NOW, 4000) }));
  stored.sessions.createSession(aStep(9, 2));
  const newestFirst = [late, ...[6, 5, 4, 3, 2, 1].map(idOf)];
  expect(listed(stored)).toEqual(newestFirst);
  expect(listed(stored, { limit: 3 })).toEqual(newestFirst.slice(0, 3));
  expect(listed(stored, { limit: 2, before: idOf(5) })).toEqual(newestFirst.slice(3, 5));
  expect(listed(stored, { limit: 2, before: idOf(4) })).toEqual(newestFirst.slice(4, 6));
  expect(listed(stored, { before: idOf(1) })).toEqual([]);
});

it('a page after something that is no run is not found', () => {
  const stored = storedRuns(2);
  stored.sessions.createSession(aStep(3, 2));
  for (const before of [idOf(3), idOf(9)]) {
    expect(() => listed(stored, { before })).toThrow(new NotFoundError(`Run not found: ${before}`));
  }
});

it('lists the runs of one project and of one kind', () => {
  const stored = storedRuns(2);
  const project = { id: idOf(7), name: 'other', repo_path: '/projects/other', created_at: NOW };
  stored.database.run(sql`INSERT INTO projects ${inserted(project)}`);
  stored.runs.createRun(aRun(3, { project_id: idOf(7) }));
  stored.sessions.createSession(anotherSession(4, { project_id: idOf(7) }));
  expect(listed(stored, { project_id: idOf(7) })).toEqual([idOf(4), idOf(3)]);
  expect(listed(stored, { project_id: idOf(8) })).toEqual([]);
  expect(listed(stored, { kind: 'workflow' })).toEqual([idOf(3), idOf(2)]);
  expect(listed(stored, { kind: 'session' })).toEqual([idOf(4), ID]);
  expect(listed(stored, { kind: 'session', project_id: ID })).toEqual([ID]);
  expect(listed(stored, { kind: 'workflow', before: idOf(4) })).toEqual([idOf(3), idOf(2)]);
});

it('only runs with a question you can still answer are listed as asking', () => {
  const stored = storedRuns(2, 3);
  for (const number of [4, 5]) stored.sessions.createSession(anotherSession(number));
  stored.sessions.createSession(aStep(6, 2));
  stored.sessions.createSession(aStep(7, 3));
  for (const number of [4, 5, 6]) ask(stored, number, 'Which one?');
  stored.sessions.updateSession({ ...stored.sessions.getSession(idOf(5)), archived_at: NOW });
  expect(listed(stored, { asking: true })).toEqual([idOf(4), idOf(2)]);
  const records = new SqliteRunRepository(stored.database);
  const questions = (asking: boolean) => [...records.listRunRecords({ ...EVERYTHING, asking }).questions.keys()].sort();
  expect(questions(true)).toEqual([idOf(4), idOf(6)]);
  expect(questions(false)).toEqual([idOf(4), idOf(5), idOf(6)]);
  expect(listed(stored, { asking: true, kind: 'session' })).toEqual([idOf(4)]);
});

it('a run is read with everything a page shows of it', () => {
  const stored = storedRuns(3);
  const run = aRun(2, { state: 'waiting_input' });
  stored.runs.createRun(run, ['ui', 'fix']);
  for (const step of [aStep(9, 2), aStep(8, 2), aStep(7, 3)]) stored.sessions.createSession(step);
  for (const [session, model] of [
    [9, 'sonnet'],
    [9, 'opus'],
    [9, 'sonnet'],
    [8, null],
    [7, 'other'],
  ] as const)
    addUsage(stored, session, model);
  ask(stored, 9, 'Which one?');
  ask(stored, 7, 'Not this one');
  stored.runs.recordHead(idOf(2), ONE, { handedOver: true });
  stored.runs.recordHead(idOf(3), TWO, { handedOver: true });
  const once = { input_tokens: 1, output_tokens: 20, cache_read_tokens: 300, cache_write_tokens: 4000 };
  expect(recordsOf(stored, 2)).toEqual({
    sessions: [9, 8].map((number) => stored.sessions.getSession(idOf(number))),
    workflows: [run],
    facts: new Map([[idOf(2), stored.runs.runFacts(idOf(2))]]),
    questions: new Map([[idOf(9), 'Which one?']]),
    pull_requests: new Map(),
    models: new Map([[idOf(9), ['opus', 'sonnet']]]),
    tags: new Map([[idOf(2), ['fix', 'ui']]]),
    usage: new Map([
      [idOf(9), { input_tokens: 3, output_tokens: 60, cache_read_tokens: 900, cache_write_tokens: 12_000 }],
      [idOf(8), once],
    ]),
  });
  expect(stored.runs.runFacts(idOf(2)).head).toBe(ONE);
});

it('a session without a run is read alone, and a step is not a run', () => {
  const stored = storedRuns(2);
  stored.sessions.createSession(aStep(3, 2));
  const alone = recordsOf(stored, 1);
  expect(alone.sessions).toEqual([stored.session]);
  expect(alone.workflows).toEqual([]);
  expect(alone.facts).toEqual(new Map());
  expect(alone.tags).toEqual(new Map([[ID, ['before']]]));
  for (const number of [3, 9]) expect(buildRuns(recordsOf(stored, number))).toEqual([]);
});

it('a run without a commit has facts without a head', () => {
  const stored = storedRuns(2);
  expect(recordsOf(stored, 2).facts).toEqual(new Map([[idOf(2), stored.runs.runFacts(idOf(2))]]));
  expect(recordsOf(stored, 2).facts.get(idOf(2))?.head).toBeNull();
});

it('a question that was too long to save says so', () => {
  const stored = storedRuns();
  ask(stored, 1, 'x'.repeat(9000));
  expect(recordsOf(stored, 1).questions).toEqual(new Map([[ID, 'This question is too long to show.']]));
});

it('a pull request is read only for a run with a copy of its project', () => {
  const stored = storedRuns(2, 3);
  const nothing = {
    commit: null,
    number: null,
    url: null,
    state: null,
    judgement: null,
    read_at: null,
    problem: null,
    message: null,
    question: null,
    merge: null,
  };
  const request = { run_id: idOf(2), wanted_commit: ONE };
  stored.database.run(sql`INSERT INTO run_pull_requests ${inserted(request)}`);
  expect(recordsOf(stored, 2).pull_requests).toEqual(new Map());
  for (const number of [2, 3]) stored.database.run(sql`INSERT INTO run_copies ${inserted({ run_id: idOf(number), fetched_at: NOW })}`);
  expect(recordsOf(stored, 3).pull_requests).toEqual(new Map([[idOf(3), nothing]]));
  expect(recordsOf(stored, 2).pull_requests).toEqual(new Map([[idOf(2), { ...nothing, commit: ONE }]]));
  stored.database.run(sql`UPDATE run_pull_requests SET state = 'none'`);
  expect(recordsOf(stored, 2).pull_requests.get(idOf(2))?.state).toBeNull();
});

it('a pull request comes with its checks, its problem and the merge of the same commit', () => {
  const stored = storedRuns(2);
  const judgement = { verdict: 'failed', checks: ['lint'], passed: 1, total: 2, conflict: false };
  const request = {
    run_id: idOf(2),
    wanted_commit: ONE,
    number: 7,
    url: 'https://x/pull/7',
    state: 'open',
    judgement_json: JSON.stringify(judgement),
    read_at: NOW,
    problem: 'refused',
    problem_message: 'No',
  };
  const approval = {
    run_id: idOf(2),
    commit_sha: ONE,
    approved_by: 'owner',
    approved_at: NOW,
    state: 'refused',
    message: 'GitHub said "no"',
  };
  stored.database.run(sql`INSERT INTO run_copies ${inserted({ run_id: idOf(2), fetched_at: NOW })}`);
  stored.database.run(sql`INSERT INTO run_pull_requests ${inserted(request)}`);
  stored.database.run(sql`INSERT INTO run_approvals ${inserted(approval)}`);
  const found = {
    commit: ONE,
    number: 7,
    url: 'https://x/pull/7',
    state: 'open',
    judgement,
    read_at: NOW,
    problem: 'refused',
    message: 'No',
    question: null,
    merge: { state: 'refused', message: 'GitHub said "no"' },
  };
  expect(recordsOf(stored, 2).pull_requests.get(idOf(2))).toEqual(found);
  stored.database.run(sql`UPDATE run_approvals SET commit_sha = ${TWO}`);
  expect(recordsOf(stored, 2).pull_requests.get(idOf(2))).toEqual({ ...found, merge: null });
});

it('reads runs also after a later version added a column', () => {
  const stored = storedRuns(2);
  stored.runs.addReturn({
    run_id: idOf(2),
    number: 1,
    source: 'checks',
    commit_sha: null,
    report: null,
    session_id: ID,
    new_agent: true,
    created_at: NOW,
  });
  for (const table of ['orchestrator_runs', 'run_returns', 'run_pull_requests', 'run_copies', 'token_usage']) {
    stored.database.runScript(`ALTER TABLE ${table} ADD COLUMN added_later TEXT NOT NULL DEFAULT 'new'`);
  }
  expect(stored.runs.getRun(idOf(2))).toEqual(aRun(2));
  expect(stored.runs.listReturns(idOf(2))).toHaveLength(1);
  expect(listed(stored)).toEqual([idOf(2), ID]);
});
