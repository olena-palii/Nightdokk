import { z } from 'zod';
import { OpenApproval, openApproval } from './approvals.ts';
import { InvalidValueError, NotFoundError } from './errors.ts';
import { Id } from './ids.ts';
import { change, create, model } from './model.ts';
import { RunPullRequest } from './pullRequests.ts';
import { HeldReason } from './queueHolds.ts';
import type { RunRecords } from './repositories.ts';
import { isWithoutAnswer, requestQuestion } from './requestQuestions.ts';
import {
  BranchFetchFailedReason,
  CancellingReason,
  LaunchFailedReason,
  NoConnectionReason,
  NodeUnavailableReason,
  type OrchestratorRun,
  ProfileUnreadableReason,
  RetriesExhaustedReason,
  RetryingReason,
  RoundsExhaustedReason,
  SessionFailedReason,
  StepFailedReason,
  UsageLimitReason,
} from './run.ts';
import { RunStage, skippedStages, stage } from './runStages.ts';
import type { Session } from './session.ts';
import { SignedOutReason } from './signIns.ts';
import { OverloadedReason } from './startPace.ts';
import type { QueueHold } from './starts.ts';
import { SessionState, TERMINAL_STATES, WORKING_STATES } from './stateMachine.ts';
import { Time } from './time.ts';
import { TokenCounts } from './usage.ts';

const PauseReason = z.discriminatedUnion('kind', [
  UsageLimitReason,
  NodeUnavailableReason,
  NoConnectionReason,
  SignedOutReason,
  OverloadedReason,
  RetryingReason,
]);
type PauseReason = z.infer<typeof PauseReason>;

const SessionReason = z.discriminatedUnion('kind', [SessionFailedReason, CancellingReason, ...PauseReason.options]);
type SessionReason = z.infer<typeof SessionReason>;

const WorkflowReason = z.discriminatedUnion('kind', [
  LaunchFailedReason,
  StepFailedReason,
  BranchFetchFailedReason,
  RetriesExhaustedReason,
  RoundsExhaustedReason,
  ProfileUnreadableReason,
  CancellingReason,
  HeldReason,
  ...PauseReason.options,
]);
type WorkflowReason = z.infer<typeof WorkflowReason>;

const NO_USAGE: TokenCounts = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 };

const OpenQuestion = model({ session_id: Id, id: z.int().min(1), prompt: z.string() });
type OpenQuestion = z.infer<typeof OpenQuestion>;

const StepEffort = model({ session_id: Id, models: z.array(z.string()).readonly(), usage: TokenCounts });

const runShape = {
  id: Id,
  project_id: Id,
  node_id: Id,
  title: z.string(),
  state: SessionState,
  usage: TokenCounts,
  session_ids: z.array(Id).readonly(),
  question: OpenQuestion.nullable(),
  tags: z.array(z.string()).readonly(),
  created_at: Time,
  started_at: Time.nullable(),
  finished_at: Time.nullable(),
  updated_at: Time,
};

export const SessionRun = model({
  ...runShape,
  kind: z.literal('session'),
  reason: SessionReason.nullable(),
  provider: z.string(),
  agent: z.string(),
  archiving: z.boolean(),
  archived_at: Time.nullable(),
});
export type SessionRun = z.infer<typeof SessionRun>;

export const WorkflowRun = model({
  ...runShape,
  kind: z.literal('workflow'),
  reason: WorkflowReason.nullable(),
  current_step_id: z.string().nullable(),
  approval: OpenApproval.nullable(),
  pull_request: RunPullRequest.nullable(),
  stage: RunStage,
  skipped_stages: z.array(RunStage).readonly(),
  steps: z.array(StepEffort).readonly(),
});
export type WorkflowRun = z.infer<typeof WorkflowRun>;

export const Run = z.discriminatedUnion('kind', [SessionRun, WorkflowRun]);
export type Run = z.infer<typeof Run>;

export const addCounts = (counts: readonly TokenCounts[]): TokenCounts =>
  counts.reduce(
    (sum, entry) => ({
      input_tokens: sum.input_tokens + entry.input_tokens,
      output_tokens: sum.output_tokens + entry.output_tokens,
      cache_read_tokens: sum.cache_read_tokens + entry.cache_read_tokens,
      cache_write_tokens: sum.cache_write_tokens + entry.cache_write_tokens,
    }),
    NO_USAGE,
  );

const isBeingStopped = ({ cancelling, archiving, state }: Session): boolean => cancelling || (archiving && WORKING_STATES.has(state));

const waitsForPodman = ({ ending, recovery }: Session): boolean => ending && recovery.problem?.kind === 'node_unavailable';

const hasNoConnection = ({ state, recovery }: Session): boolean =>
  (state === 'running' || state === 'paused_limit') && recovery.problem?.kind === 'no_connection';

function reasonOfPause({ provider, recovery: { problem } }: Session, resume_at: Time): PauseReason {
  if (problem === null) return { kind: 'usage_limit', resume_at };
  switch (problem.kind) {
    case 'node_unavailable':
      return { kind: 'node_unavailable' };
    case 'signed_out':
      return { kind: 'signed_out', provider };
    case 'overloaded':
      return { kind: 'overloaded', provider, resume_at };
    default:
      return { kind: 'retrying', resume_at, error: problem.error };
  }
}

function pauseReason(session: Session): PauseReason | null {
  if (session.archiving || session.archived_at !== null) return null;
  if (waitsForPodman(session)) return { kind: 'node_unavailable' };
  if (hasNoConnection(session)) return { kind: 'no_connection' };
  return session.paused_limit === null ? null : reasonOfPause(session, session.paused_limit.resume_at);
}

function sessionReason(session: Session): SessionReason | null {
  if (isBeingStopped(session)) return { kind: 'cancelling' };
  const failed: SessionReason | null = session.state === 'failed' ? { kind: 'session_failed', error: session.error_message } : null;
  return pauseReason(session) ?? failed;
}

const QUESTION_UNAVAILABLE = 'This question is no longer available.';

function questionOf(session: Session | null, prompts: ReadonlyMap<string, string>): OpenQuestion | null {
  if (session === null || session.question_id === null) return null;
  return { session_id: session.id, id: session.question_id, prompt: prompts.get(session.id) ?? QUESTION_UNAVAILABLE };
}

const sessionRun = (session: Session, records: RunRecords): SessionRun =>
  create(SessionRun, {
    kind: 'session',
    id: session.id,
    project_id: session.project_id,
    node_id: session.node_id,
    title: session.title,
    state: session.state,
    reason: sessionReason(session),
    usage: records.usage.get(session.id) ?? NO_USAGE,
    session_ids: [session.id],
    question: questionOf(session, records.questions),
    tags: records.tags.get(session.id) ?? [],
    created_at: session.created_at,
    started_at: session.started_at,
    finished_at: session.finished_at,
    updated_at: session.updated_at,
    provider: session.provider,
    agent: session.agent,
    archiving: session.archiving,
    archived_at: session.archived_at,
  });

const mayStillRun = (run: OrchestratorRun, { archiving, state }: Session): boolean =>
  run.state === 'cancelled' && archiving && !TERMINAL_STATES.has(state);

function followsPause(run: OrchestratorRun, { kind }: PauseReason): boolean {
  const reconnects = run.state === 'running' && kind === 'no_connection';
  return run.state === 'paused_limit' || reconnects || kind === 'node_unavailable';
}

function workflowReason(run: OrchestratorRun, last: Session | null): WorkflowReason | null {
  if (last === null) return run.failure;
  if (isBeingStopped(last) || mayStillRun(run, last)) return { kind: 'cancelling' };
  const latest = pauseReason(last);
  return latest !== null && followsPause(run, latest) ? latest : run.failure;
}

function factsOf(run: OrchestratorRun, { facts }: RunRecords) {
  const found = facts.get(run.id);
  if (found === undefined) throw new NotFoundError(`The facts of run ${run.id} were not read`);
  return found;
}

function requestOf(run: OrchestratorRun, records: RunRecords, works: boolean): RunPullRequest | null {
  const request = records.pull_requests.get(run.id);
  if (request === undefined) return null;
  const question = requestQuestion(request, factsOf(run, records), run.state);
  const isAboutChecks = question !== null && isWithoutAnswer(question);
  return change(RunPullRequest, request, { question: works && isAboutChecks ? null : question });
}

function startOf(steps: readonly Session[]): Time | null {
  const started = steps.map(({ started_at }) => started_at).filter((time) => time !== null);
  return started.sort().at(0) ?? null;
}

const effortOf = ({ id }: Session, { models, usage }: RunRecords) => ({
  session_id: id,
  models: models.get(id) ?? [],
  usage: usage.get(id) ?? NO_USAGE,
});

const asksAboutRequest = (request: RunPullRequest | null): boolean => request !== null && request.question !== null;

const isWorking = (session: Session | null): boolean => session !== null && !TERMINAL_STATES.has(session.state);

function workflowRun(run: OrchestratorRun, steps: readonly Session[], records: RunRecords): WorkflowRun {
  const last = steps.at(-1) ?? null;
  const works = isWorking(last);
  const question = TERMINAL_STATES.has(run.state) ? null : questionOf(last, records.questions);
  const request = requestOf(run, records, works);
  const state = question !== null || asksAboutRequest(request) ? 'waiting_input' : run.state;
  const ready = openApproval(run, steps);
  const finished = ready !== null || run.state === 'completed';
  const facts = factsOf(run, records);
  const efforts = steps.map((step) => effortOf(step, records));
  return create(WorkflowRun, {
    kind: 'workflow',
    id: run.id,
    project_id: run.project_id,
    node_id: run.node_id,
    title: run.name,
    state,
    reason: workflowReason(run, last),
    usage: addCounts(efforts.map(({ usage }) => usage)),
    session_ids: steps.map(({ id }) => id),
    question,
    tags: records.tags.get(run.id) ?? [],
    created_at: run.created_at,
    started_at: startOf(steps),
    finished_at: TERMINAL_STATES.has(state) ? run.updated_at : null,
    updated_at: run.updated_at,
    current_step_id: run.current_step_id,
    approval: request === null ? ready : null,
    pull_request: request,
    stage: works ? 'work' : stage(facts, { finished }),
    skipped_stages: skippedStages(facts, { finished }),
    steps: efforts,
  });
}

const placeOf = ({ created_at, id }: Run): string => `${created_at} ${id}`;

function newestFirst(one: Run, other: Run): number {
  if (placeOf(one) === placeOf(other)) return 0;
  return placeOf(one) < placeOf(other) ? 1 : -1;
}

export function buildRuns(records: RunRecords): Run[] {
  const steps = new Map<string, Session[]>(records.workflows.map(({ id }) => [id, []]));
  const runs: Run[] = [];
  for (const session of records.sessions) {
    if (session.orchestrator === null) {
      runs.push(sessionRun(session, records));
      continue;
    }
    const own = steps.get(session.orchestrator.run_id);
    if (own === undefined) throw new InvalidValueError(`Session ${session.id} belongs to a run that was not read`);
    own.push(session);
  }
  runs.push(...records.workflows.map((run) => workflowRun(run, steps.get(run.id) ?? [], records)));
  return runs.sort(newestFirst);
}

export function withHold(run: Run, holds: ReadonlyMap<string, QueueHold>): Run {
  const hold = holds.get(run.id);
  return hold === undefined || run.state !== 'queued' ? run : change(Run, run, { reason: { kind: 'held', hold } });
}

export function withoutNode(run: Run): Run {
  if (!WORKING_STATES.has(run.state) || run.reason?.kind === 'cancelling') return run;
  return change(Run, run, { reason: { kind: 'node_unavailable' } });
}
