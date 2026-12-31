import type { AgentSession, Run, RunStatus, RunStep, StepState } from './types';

export function isRunOver({ status, pr }: Run): boolean {
  return status.state === 'cancelled' || (status.state === 'completed' && pr?.review !== 'awaiting_you');
}

function workStatus(run: Run, steps: readonly RunStep[]): RunStatus {
  const has = (state: StepState) => steps.some((step) => step.state === state);
  const paused = run.status.state === 'paused_user' || run.status.state === 'paused_limit';
  if (has('running')) return paused ? run.status : { state: 'running' };
  if (has('failed')) return { state: 'failed' };
  if (has('cancelled')) return { state: 'cancelled' };
  if (!has('waiting')) return { state: 'completed' };
  return run.status.state === 'paused_limit' ? run.status : { state: 'paused_user' };
}

const NOT_OF_A_SESSION = {
  kind: 'job',
  report: '',
  agentSessions: [],
  contextPercent: null,
  question: null,
  planning: undefined,
  pr: null,
  budget: null,
  loops: [],
  events: [],
  tags: [],
  findings: [],
  commits: [],
  files: [],
  artifacts: [],
} satisfies Partial<Run>;

function conversation(run: Run, session: AgentSession, steps: readonly RunStep[]) {
  if (session.agent === null) return { status: run.status, now: run.now, stream: run.stream, elapsedSec: run.elapsedSec };
  return {
    status: workStatus(run, steps),
    now: steps.at(-1)?.label ?? session.task,
    stream: session.stream,
    elapsedSec: steps.reduce((sum, step) => sum + step.minutes * 60, 0),
  };
}

function ranWith(run: Run, step: RunStep | undefined) {
  const { stage = run.stage, model, modelVersion, effort } = step ?? run;
  return { stage, model, modelVersion, effort };
}

function sessionRun(run: Run, session: AgentSession): Run {
  const steps = run.steps.filter((step) => session.stepIds.includes(step.id));
  return {
    ...run,
    ...NOT_OF_A_SESSION,
    ...conversation(run, session, steps),
    ...ranWith(run, steps.at(-1)),
    id: session.id,
    title: `${session.role} · ${run.title}`,
    profile: session.agent ?? session.role,
    agentOf: { runId: run.id, role: session.role, task: session.agent === null ? null : session.task },
    archived: isRunOver(run) ? true : undefined,
    steps,
    review: { summary: run.review.summary, criteria: [], blocks: [] },
  };
}

export function agentSessionRuns(runs: readonly Run[]): Run[] {
  return runs.flatMap((run) => (run.agentSessions ?? []).map((session) => sessionRun(run, session)));
}

export function sessionOfStep(run: Run, stepId: string): string | undefined {
  return run.agentSessions?.find((session) => session.stepIds.includes(stepId))?.id;
}
