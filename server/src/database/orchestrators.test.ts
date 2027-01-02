import { expect, it } from 'vitest';
import { NotFoundError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { OrchestratorRunState, RunReturn } from '../core/run.ts';
import { later } from '../core/time.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { aRun, aStep, storedRuns } from '../test/storedRuns.ts';
import { sql } from './sql.ts';

const ONE = '1'.repeat(40);
const TWO = '2'.repeat(40);

const aReturn = (number: number, fields: Partial<RunReturn> = {}): RunReturn =>
  create(RunReturn, { run_id: idOf(2), number, source: 'checks', session_id: ID, new_agent: true, created_at: NOW, ...fields });

it('every field of a run comes back', () => {
  const { runs } = storedRuns(2);
  const full = aRun(3, {
    name: 'Їжак',
    state: 'failed',
    failure: { kind: 'rounds_exhausted', step_id: 'step', rounds: 3, cause: 'comments' },
    source_ref: 'develop',
    updated_at: later(NOW, 9000),
  });
  runs.createRun(full);
  expect(runs.getRun(idOf(3))).toEqual(full);
  expect(runs.getRun(idOf(2))).toEqual(aRun(2));
});

it('an update changes only the state, the step, the failure and the time', () => {
  const { runs } = storedRuns(2, 3);
  const failure = { kind: 'launch_failed', step_id: 'step', error: 'no image' } as const;
  const changed = { state: 'failed', current_step_id: null, failure, updated_at: later(NOW, 60_000) } as const;
  runs.updateRun(aRun(2, { ...changed, name: 'Other', source_ref: 'other', created_at: NOW }));
  expect(runs.getRun(idOf(2))).toEqual(aRun(2, changed));
  expect(runs.getRun(idOf(3))).toEqual(aRun(3));
  runs.updateRun(aRun(2));
  expect(runs.getRun(idOf(2))).toEqual(aRun(2));
});

it('a run that does not exist is not found, and its update changes nothing', () => {
  const { runs } = storedRuns(2);
  expect(() => runs.getRun(idOf(9))).toThrow(new NotFoundError(`Orchestrator run not found: ${idOf(9)}`));
  runs.updateRun(aRun(9, { state: 'running' }));
  expect(runs.listRunningRuns()).toEqual([]);
});

it('tags are saved with the run, and not without it', () => {
  const { database, runs } = storedRuns();
  runs.createRun(aRun(2), ['ui', 'fix', 'ui']);
  const tags = sql`SELECT tag FROM run_tags WHERE run_id != ${ID} ORDER BY tag`;
  expect(database.all(tags)).toEqual([{ tag: 'fix' }, { tag: 'ui' }]);
  expect(() => runs.createRun(aRun(3, { project_id: idOf(9) }), ['lost'])).toThrow('FOREIGN KEY');
  expect(database.all(tags)).toEqual([{ tag: 'fix' }, { tag: 'ui' }]);
});

it('lists runs by their state, those that wait in the order they were created', () => {
  const { runs } = storedRuns();
  const states = [...OrchestratorRunState.options, ...OrchestratorRunState.options];
  for (const [index, state] of states.entries()) runs.createRun(aRun(50 - index, { state }));
  const numbersOf = (found: readonly { id: string }[]) => found.map(({ id }) => Number(id.slice(-2)));
  expect(numbersOf(runs.listQueuedRuns())).toEqual([50, 43]);
  expect(numbersOf(runs.listWaitingRuns())).toEqual([48, 41]);
  expect(numbersOf(runs.listRunningRuns()).sort()).toEqual([40, 42, 47, 49]);
});

it('the sessions of the steps come in the order they were created', () => {
  const { runs, sessions } = storedRuns(2, 3);
  const steps = [aStep(9, 2), aStep(4, 2), aStep(6, 2)];
  for (const step of [...steps, aStep(5, 3)]) sessions.createSession(step);
  expect(runs.stepSessions(idOf(2))).toEqual(steps);
  expect(runs.stepSessions(idOf(9))).toEqual([]);
});

it('the facts of a run are those of its newest commit', () => {
  const { database, runs } = storedRuns(2, 3);
  const none = { head: null, handed_over: new Set(), checks_passed: new Map(), unchecked: new Set(), reviewed: new Set(), issues: [] };
  expect(runs.runFacts(idOf(2))).toEqual(none);
  runs.recordHead(idOf(2), ONE, { handedOver: false });
  expect(runs.runFacts(idOf(2))).toEqual({ ...none, head: ONE });
  runs.recordHead(idOf(2), ONE, { handedOver: true });
  runs.recordHead(idOf(2), ONE, { handedOver: false });
  expect(runs.runFacts(idOf(2))).toEqual({ ...none, head: ONE, handed_over: new Set([ONE]) });
  database.run(sql`UPDATE run_commits SET checks_passed = 0, reviewed = 1, unchecked = 1`);
  expect(runs.runFacts(idOf(2))).toEqual({
    ...none,
    head: ONE,
    handed_over: new Set([ONE]),
    checks_passed: new Map([[ONE, false]]),
    unchecked: new Set([ONE]),
    reviewed: new Set([ONE]),
  });
  database.run(sql`UPDATE run_commits SET checks_passed = 1, unchecked = 0`);
  expect(runs.runFacts(idOf(2))).toMatchObject({ unchecked: new Set(), reviewed: new Set([ONE]) });
  expect(runs.runFacts(idOf(2)).checks_passed).toEqual(new Map([[ONE, true]]));
  runs.recordHead(idOf(2), TWO, { handedOver: false });
  expect(runs.runFacts(idOf(2))).toEqual({ ...none, head: TWO });
  expect(runs.runFacts(idOf(3))).toEqual(none);
});

it('a commit that is refused does not become the newest one', () => {
  const { runs } = storedRuns(2);
  runs.recordHead(idOf(2), ONE, { handedOver: true });
  expect(() => runs.recordHead(idOf(2), 'HEAD', { handedOver: true })).toThrow('CHECK constraint');
  expect(runs.runFacts(idOf(2)).head).toBe(ONE);
});

it('the checks of every commit are known, also of one that goes on without them', () => {
  const { database, runs } = storedRuns(2, 3);
  const [passed, failed, unchecked, failedUnchecked, open] = ['a', 'b', 'c', 'd', 'e'].map((digit) => digit.repeat(40));
  for (const commit of [passed, failed, unchecked, failedUnchecked, open]) runs.recordHead(idOf(2), String(commit), { handedOver: true });
  runs.recordHead(idOf(3), ONE, { handedOver: true });
  database.run(sql`UPDATE run_commits SET checks_passed = 1 WHERE commit_sha IN (${String(passed)}, ${ONE})`);
  database.run(sql`UPDATE run_commits SET checks_passed = 0 WHERE commit_sha IN (${String(failed)}, ${String(failedUnchecked)})`);
  database.run(sql`UPDATE run_commits SET unchecked = 1 WHERE commit_sha IN (${String(unchecked)}, ${String(failedUnchecked)})`);
  expect(runs.checksPassed(idOf(2))).toEqual(
    new Map([
      [passed, true],
      [failed, false],
      [unchecked, true],
      [failedUnchecked, false],
    ]),
  );
});

it('returns come back in their order, each with its own number', () => {
  const { runs } = storedRuns(2, 3);
  const second = aReturn(2, { source: 'comments', commit_sha: ONE, report: 'tests\0failed', new_agent: false });
  runs.addReturn(second);
  runs.addReturn(aReturn(1, { source: 'conflict' }));
  runs.addReturn(aReturn(1, { run_id: idOf(3) }));
  expect(runs.listReturns(idOf(2))).toEqual([aReturn(1, { source: 'conflict' }), second]);
  expect(() => runs.addReturn(aReturn(1))).toThrow('UNIQUE constraint');
});

it('a run, its session and its return are saved together or not at all', () => {
  const { runs, sessions } = storedRuns(2);
  const fail = () =>
    runs.transaction(() => {
      runs.updateRun(aRun(2, { state: 'running' }));
      sessions.createSession(aStep(4, 2));
      runs.addReturn(aReturn(1, { session_id: idOf(4) }));
      runs.recordHead(idOf(2), ONE, { handedOver: true });
      throw new Error('stop');
    });
  expect(fail).toThrow('stop');
  expect(runs.getRun(idOf(2))).toEqual(aRun(2));
  expect(runs.stepSessions(idOf(2))).toEqual([]);
  expect(runs.listReturns(idOf(2))).toEqual([]);
  expect(runs.runFacts(idOf(2)).head).toBeNull();
});
