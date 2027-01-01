import fc from 'fast-check';
import { expect, it } from 'vitest';
import { aSession, idOf, NOW, runFields } from '../test/samples.ts';
import { InvalidValueError } from './errors.ts';
import { create } from './model.ts';
import { RunPullRequest } from './pullRequests.ts';
import type { RunRecords } from './repositories.ts';
import { OrchestratorRun, OrchestratorRunState, type RunFacts } from './run.ts';
import { addCounts, buildRuns, type Run, withHold, withoutNode, type WorkflowRun } from './runs.ts';
import { skippedStages, stage } from './runStages.ts';
import { changeSession, ResumeProblem, type Session } from './session.ts';
import type { QueueHold } from './starts.ts';
import { SessionState } from './stateMachine.ts';
import { later } from './time.ts';
import type { TokenCounts } from './usage.ts';

const ENDED: readonly string[] = ['completed', 'failed', 'cancelled'];
const COMMIT = 'a'.repeat(40);
const isOver = (state: string): boolean => ENDED.includes(state);

const count = fc.nat({ max: 1_000_000 });
const counts: fc.Arbitrary<TokenCounts> = fc.record({
  input_tokens: count,
  output_tokens: count,
  cache_read_tokens: count,
  cache_write_tokens: count,
});
const commits = fc.constantFrom(COMMIT, 'b'.repeat(40));
const commitSets = fc.uniqueArray(commits).map((found) => new Set(found));
const factSets: fc.Arbitrary<RunFacts> = fc.record({
  head: fc.option(commits),
  handed_over: commitSets,
  checks_passed: fc.array(fc.tuple(commits, fc.boolean())).map((found) => new Map(found)),
  unchecked: fc.constant(new Set<string>()),
  reviewed: commitSets,
  issues: fc.constant([]),
});
const plannedSessions = fc.record({
  state: fc.constantFrom(...SessionState.options),
  isOffline: fc.boolean(),
  usage: fc.array(counts, { maxLength: 4 }),
});
type PlannedSession = typeof plannedSessions extends fc.Arbitrary<infer T> ? T : never;
const plans = fc.record({
  singles: fc.array(plannedSessions, { maxLength: 6 }),
  workflows: fc.array(
    fc.record({
      state: fc.constantFrom(...OrchestratorRunState.options),
      steps: fc.array(plannedSessions, { maxLength: 5 }),
      facts: factSets,
    }),
    { maxLength: 4 },
  ),
});
type Plan = typeof plans extends fc.Arbitrary<infer T> ? T : never;

function sessionOf(number: number, { state, isOffline }: PlannedSession, run: string | null): Session {
  const id = idOf(1000 + number);
  return aSession({
    id,
    orchestrator: run === null ? null : { run_id: run, step_id: 'step' },
    title: `Session ${String(number)}`,
    state,
    question_id: state === 'waiting_input' ? number + 1 : null,
    paused_limit: state === 'paused_limit' ? { resume_at: NOW } : null,
    error_message: state === 'failed' ? 'broke' : null,
    branch_name: `nightdokk/${run ?? id}`,
    started_at: state === 'queued' ? null : later(NOW, number),
    finished_at: isOver(state) ? NOW : null,
    created_at: later(NOW, number * 1000),
    updated_at: later(NOW, number * 1000),
    recovery: { problem: isOffline ? { kind: 'no_connection', error: 'No connection.' } : null },
  });
}

const runOf = (index: number, state: OrchestratorRunState): OrchestratorRun =>
  create(OrchestratorRun, {
    ...runFields,
    id: idOf(500 + index),
    name: `Workflow ${String(index)}`,
    state,
    failure: state === 'failed' || state === 'cancelled' ? { kind: 'retries_exhausted', step_id: 'step' } : null,
    updated_at: later(NOW, 3_600_000),
  });

const NOTHING: RunRecords = {
  sessions: [],
  workflows: [],
  usage: new Map(),
  models: new Map(),
  tags: new Map(),
  facts: new Map(),
  questions: new Map(),
  pull_requests: new Map(),
};

const tagsOf = (id: string): string[] => (/[02468]$/.test(id) ? [`tag-${id.slice(-1)}`, 'shared'] : []);

function recordsOf({ singles, workflows }: Plan): RunRecords {
  const runs = workflows.map(({ state }, index) => runOf(index, state));
  const planned = [
    ...singles.map((session) => ({ session, run: null })),
    ...workflows.flatMap(({ steps }, index) => steps.map((session) => ({ session, run: idOf(500 + index) }))),
  ];
  const sessions = planned.map(({ session, run }, number) => sessionOf(number, session, run));
  const heads = [...sessions.filter(({ orchestrator }) => orchestrator === null), ...runs].map(({ id }) => id);
  return {
    sessions,
    workflows: runs,
    usage: new Map(planned.map(({ session }, number) => [idOf(1000 + number), addCounts(session.usage)])),
    models: new Map(sessions.map(({ id }) => [id, [`model-${id.slice(-1)}`]])),
    tags: new Map(heads.filter((id) => tagsOf(id).length > 0).map((id) => [id, tagsOf(id)])),
    facts: new Map(workflows.map(({ facts }, index) => [idOf(500 + index), facts])),
    questions: new Map(sessions.map(({ id, title }) => [id, `Question of ${title}`])),
    pull_requests: new Map(),
  };
}

const stepsOf = ({ id }: Run, { sessions }: RunRecords): Session[] =>
  sessions.filter((session) => session.id === id || session.orchestrator?.run_id === id);
const workflowsOf = (runs: Run[]): WorkflowRun[] => runs.filter((run) => run.kind === 'workflow');
const forEachPlan = (check: (records: RunRecords, runs: Run[], plan: Plan) => void): void =>
  fc.assert(
    fc.property(plans, (plan) => {
      const records = recordsOf(plan);
      check(records, buildRuns(records), plan);
    }),
  );

it('every session belongs to exactly one run', () => {
  forEachPlan((records, runs, { singles, workflows }) => {
    const owned = runs.flatMap(({ session_ids }) => session_ids);
    expect(owned.toSorted()).toEqual(records.sessions.map(({ id }) => id).toSorted());
    expect(runs).toHaveLength(singles.length + workflows.length);
  });
});

it('run usage adds up to every recorded row', () => {
  forEachPlan((records, runs, { singles, workflows }) => {
    const rows = [...singles, ...workflows.flatMap(({ steps }) => steps)].flatMap(({ usage }) => usage);
    const total = addCounts(runs.map(({ usage }) => usage));
    for (const kind of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens'] as const) {
      expect(total[kind]).toBe(rows.reduce((sum, row) => sum + row[kind], 0));
    }
    for (const run of runs) expect(run.usage).toEqual(addCounts(run.session_ids.map((id) => records.usage.get(id) ?? fail())));
  });
});

function fail(): never {
  throw new Error('This was not read');
}

const waitsForConnection = ({ state, recovery }: Session): boolean =>
  ['running', 'paused_limit'].includes(state) && recovery.problem !== null;

function expectedReason(stored: OrchestratorRun, latest: Session | undefined): unknown {
  const isPaused = stored.state === 'paused_limit';
  if (latest === undefined || !(isPaused || stored.state === 'running')) return stored.failure;
  if (waitsForConnection(latest)) return { kind: 'no_connection' };
  return isPaused && latest.state === 'paused_limit' ? { kind: 'usage_limit', resume_at: NOW } : stored.failure;
}

function expectedSessionReason(session: Session): unknown {
  if (waitsForConnection(session)) return { kind: 'no_connection' };
  if (session.state === 'paused_limit') return { kind: 'usage_limit', resume_at: NOW };
  return session.state === 'failed' ? { kind: 'session_failed', error: 'broke' } : null;
}

it('a run reports the state and reason it is in', () => {
  forEachPlan((records, runs) => {
    for (const run of runs) {
      expect(run.finished_at !== null).toBe(isOver(run.state));
      const latest = stepsOf(run, records).at(-1);
      const stored = records.workflows.find(({ id }) => id === run.id);
      if (stored === undefined) {
        expect([run.state, run.reason]).toEqual([latest?.state, expectedSessionReason(latest ?? fail())]);
      } else {
        const asks = latest?.state === 'waiting_input' && !isOver(stored.state);
        expect([run.state, run.reason]).toEqual([asks ? 'waiting_input' : stored.state, expectedReason(stored, latest)]);
      }
    }
  });
});

it('a run carries the tags stored under its id', () => {
  forEachPlan((_, runs) => {
    for (const run of runs) expect(run.tags).toEqual(tagsOf(run.id));
  });
});

it('a workflow run is in the stage its facts give', () => {
  forEachPlan((records, runs) => {
    for (const run of workflowsOf(runs)) {
      const finished = run.state === 'completed' || run.approval !== null;
      const facts = records.facts.get(run.id) ?? fail();
      const latest = stepsOf(run, records).at(-1);
      const works = latest !== undefined && !isOver(latest.state);
      expect(run.stage).toBe(works ? 'work' : stage(facts, { finished }));
      expect(run.skipped_stages).toEqual(skippedStages(facts, { finished }));
    }
  });
});

it('runs are listed newest first', () => {
  forEachPlan((_, runs) => {
    const keys = runs.map(({ created_at, id }) => `${created_at} ${id}`);
    expect(keys).toEqual(keys.toSorted().toReversed());
  });
});

it('a session comes before a run with the same id and time', () => {
  const facts: RunFacts = {
    head: null,
    handed_over: new Set(),
    checks_passed: new Map(),
    unchecked: new Set(),
    reviewed: new Set(),
    issues: [],
  };
  const workflows = [create(OrchestratorRun, runFields)];
  const runs = buildRuns({ ...NOTHING, sessions: [aSession()], workflows, facts: new Map([[runFields.id, facts]]) });
  expect(runs.map(({ kind }) => kind)).toEqual(['session', 'workflow']);
});

it('a step of a run that was not read is rejected', () => {
  const orphan = sessionOf(0, { state: 'running', isOffline: false, usage: [] }, idOf(99));
  const build = () => buildRuns({ ...NOTHING, sessions: [orphan] });
  expect(build).toThrow(InvalidValueError);
  expect(build).toThrow(`Session ${orphan.id} belongs to a run that was not read`);
});

it('a run shows the question of the step that waits for you', () => {
  forEachPlan((records, runs) => {
    for (const run of runs) {
      const latest = stepsOf(run, records).at(-1);
      if (latest === undefined || latest.question_id === null || isOver(run.state)) expect(run.question).toBeNull();
      else {
        expect(run.state).toBe('waiting_input');
        expect(run.question).toEqual({ session_id: latest.id, id: latest.question_id, prompt: `Question of ${latest.title}` });
      }
    }
  });
});

it('a workflow run lists the effort of each step in order', () => {
  forEachPlan((records, runs) => {
    for (const run of workflowsOf(runs)) {
      expect(run.steps.map(({ session_id }) => session_id)).toEqual(run.session_ids);
      expect(run.session_ids).toEqual(stepsOf(run, records).map(({ id }) => id));
      expect(addCounts(run.steps.map(({ usage }) => usage))).toEqual(run.usage);
      for (const { session_id, models } of run.steps) expect(models).toEqual(records.models.get(session_id));
    }
  });
});

it('a workflow run shows an approval only while its gate waits', () => {
  forEachPlan((_, runs, { workflows }) => {
    for (const run of workflowsOf(runs)) {
      const planned = workflows[Number(run.id.slice(-3)) - 500] ?? fail();
      const waits = planned.state === 'waiting_input' && planned.steps.length > 0;
      expect(run.approval).toEqual(waits ? { session_id: run.session_ids.at(-1) } : null);
    }
  });
});

it('a run starts with its first step and ends with its last change', () => {
  forEachPlan((records, runs) => {
    for (const run of workflowsOf(runs)) {
      const started = stepsOf(run, records).flatMap(({ started_at }) => started_at ?? []);
      expect(run.started_at).toBe(started.toSorted().at(0) ?? null);
      expect(run.finished_at).toBe(isOver(run.state) ? later(NOW, 3_600_000) : null);
    }
  });
});

const onlyRun = (records: Partial<RunRecords>): Run => buildRuns({ ...NOTHING, ...records })[0] ?? fail();
const PROBLEMS = {
  node_unavailable: { kind: 'node_unavailable' },
  no_connection: { kind: 'no_connection' },
  signed_out: { kind: 'signed_out', provider: 'codex' },
  overloaded: { kind: 'overloaded', provider: 'codex', resume_at: NOW },
  retrying: { kind: 'retrying', resume_at: NOW, error: 'why' },
} as const;
const paused = sessionOf(0, { state: 'paused_limit', isOffline: false, usage: [] }, null);
const working = sessionOf(0, { state: 'running', isOffline: false, usage: [] }, null);

it.each(ResumeProblem.unwrap().shape.kind.options)('a pause names its problem: %s', (kind) => {
  const session = changeSession(paused, { recovery: { ...paused.recovery, problem: { kind, error: 'why' } } });
  expect(onlyRun({ sessions: [session] }).reason).toEqual(PROBLEMS[kind]);
  expect(onlyRun({ sessions: [changeSession(session, { archiving: true })] }).reason).toBeNull();
  expect(onlyRun({ sessions: [changeSession(session, { archived_at: NOW })] }).reason).toBeNull();
});

it('a session that is being stopped or waits for podman says so', () => {
  const problem = { kind: 'node_unavailable', error: 'why' } as const;
  const reasonOf = (changes: Partial<Session>) => onlyRun({ sessions: [changeSession(working, changes)] }).reason;
  expect(reasonOf({ cancelling: true })).toEqual({ kind: 'cancelling' });
  expect(reasonOf({ archiving: true })).toEqual({ kind: 'cancelling' });
  expect(reasonOf({ ending: true, recovery: { ...working.recovery, problem } })).toEqual({ kind: 'node_unavailable' });
  expect(reasonOf({ recovery: { ...working.recovery, problem } })).toBeNull();
});

const stepIn = (state: SessionState): Session => sessionOf(0, { state, isOffline: false, usage: [] }, idOf(500));
const FACTS: RunFacts = {
  head: COMMIT,
  handed_over: new Set([COMMIT]),
  checks_passed: new Map(),
  unchecked: new Set(),
  reviewed: new Set(),
  issues: [],
};
const workflowWith = (state: OrchestratorRunState, records: Partial<RunRecords>): Run =>
  onlyRun({ workflows: [runOf(0, state)], facts: new Map([[idOf(500), FACTS]]), ...records });

it('a cancelled run is cancelling while the archive of its step goes on', () => {
  const step = changeSession(stepIn('waiting_input'), { archiving: true });
  expect(workflowWith('cancelled', { sessions: [step] }).reason).toEqual({ kind: 'cancelling' });
  expect(workflowWith('failed', { sessions: [step] }).reason).toEqual({ kind: 'retries_exhausted', step_id: 'step' });
});

it('a run that waits for podman says so in every state', () => {
  const problem = { kind: 'node_unavailable', error: 'why' } as const;
  const step = changeSession(stepIn('running'), { ending: true, recovery: { ...working.recovery, problem } });
  expect(workflowWith('waiting_input', { sessions: [step] }).reason).toEqual({ kind: 'node_unavailable' });
});

it('a question without a saved text is no longer available', () => {
  expect(workflowWith('running', { sessions: [stepIn('waiting_input')] }).question?.prompt).toBe('This question is no longer available.');
});

it('a pull request asks you unless its checks belong to work that goes on', () => {
  const asking = (fields: Parameters<typeof create<typeof RunPullRequest>>[1]) => (state: SessionState) => {
    const pull_requests = new Map([[idOf(500), create(RunPullRequest, { commit: COMMIT, ...fields })]]);
    const run = workflowWith('running', { sessions: [stepIn(state)], pull_requests });
    return [run.state, run.kind === 'workflow' ? run.pull_request?.question : 'none'];
  };
  const silent = asking({ judgement: { verdict: 'silent' } });
  expect(silent('completed')).toEqual(['waiting_input', 'silent']);
  expect(silent('running')).toEqual(['running', null]);
  const signedOut = asking({ problem: 'signed_out' });
  expect(signedOut('completed')).toEqual(['waiting_input', 'signed_out']);
  expect(signedOut('running')).toEqual(['waiting_input', 'signed_out']);
  expect(asking({})('completed')).toEqual(['running', null]);
});

it('an approval on a pull request is not shown twice', () => {
  const sessions = [stepIn('completed')];
  const approvalOf = (run: Run) => (run.kind === 'workflow' ? run.approval : 'none');
  expect(approvalOf(workflowWith('waiting_input', { sessions }))).toEqual({ session_id: idOf(1000) });
  const pull_requests = new Map([[idOf(500), create(RunPullRequest, {})]]);
  expect(approvalOf(workflowWith('waiting_input', { sessions, pull_requests }))).toBeNull();
});

const HOLD: QueueHold = { kind: 'disk_full', provider: null, message: 'The disk is full', until: null };

it('only a queued run shows what holds it', () => {
  fc.assert(
    fc.property(fc.constantFrom(...OrchestratorRunState.options), fc.boolean(), (state, isHeld) => {
      const run = workflowWith(state, {});
      const expected = isHeld && state === 'queued' ? { ...run, reason: { kind: 'held', hold: HOLD } } : run;
      expect(withHold(run, new Map([[isHeld ? run.id : idOf(1), HOLD]]))).toEqual(expected);
    }),
  );
});

it('every run that works waits for podman unless it is being cancelled', () => {
  fc.assert(
    fc.property(fc.constantFrom(...SessionState.options), fc.boolean(), (state, cancelling) => {
      const run = onlyRun({ sessions: [changeSession(sessionOf(0, { state, isOffline: false, usage: [] }, null), { cancelling })] });
      const waits = ['queued', 'provisioning', 'running'].includes(state) && !cancelling;
      expect(withoutNode(run)).toEqual(waits ? { ...run, reason: { kind: 'node_unavailable' } } : run);
    }),
  );
});
