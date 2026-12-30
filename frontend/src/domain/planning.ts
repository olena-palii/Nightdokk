import { reported, type ReportEvent } from './runReports';
import { stageIds, type PlanAnswer, type PlanArtifact, type Run, type StageId, type TaskPlan } from './types';

export function questionTitle(question: string): string {
  return question.replace(/\n[\s\S]*/, '');
}

export function planMarkdown({ steps, answers }: Pick<PlanArtifact, 'steps' | 'answers'>): string {
  return [
    '# Plan',
    '',
    ...steps.map((step, index) => `${String(index + 1)}. ${step}`),
    ...answers.flatMap(({ question, answer }) => ['', '## ' + questionTitle(question), '', answer]),
  ].join('\n');
}

export function planArtifact(steps: readonly string[], answers: readonly PlanAnswer[] = []): PlanArtifact {
  const bytes = new TextEncoder().encode(planMarkdown({ steps, answers })).length;
  return { kind: 'plan', name: 'PLAN.md', steps, answers, size: `${String(bytes)} B` };
}

const PLAN_READY = 'The plan is ready. Approve it, or tell me what to change.';

function planningStatus(plan: TaskPlan): Pick<Run, 'status' | 'question' | 'now'> {
  switch (plan.state) {
    case 'thinking':
      return { status: { state: 'running' }, question: null, now: 'Reading the code and preparing the next question' };
    case 'question':
      return { status: { state: 'waiting_input', reason: 'question' }, question: plan.question, now: 'Waiting for your answer' };
    case 'awaiting_approval':
      return { status: { state: 'waiting_input', reason: 'plan_approval' }, question: null, now: 'Waiting for you to approve the plan' };
  }
}

function planningMessage(plan: TaskPlan): { kind: 'ask' | 'text'; text: string }[] {
  if (plan.state === 'thinking') return [];
  return [plan.state === 'question' ? { kind: 'ask', text: plan.question } : { kind: 'text', text: PLAN_READY }];
}

const PLAN_REPORTS: Record<TaskPlan['state'], ReportEvent> = {
  thinking: 'planning',
  question: 'plan_question',
  awaiting_approval: 'plan_ready',
};

function planningEvents(run: Run, plan: TaskPlan): Run['events'] {
  return plan.state === 'question' ? [{ atMin: Math.floor(run.elapsedSec / 60), kind: 'ask', label: questionTitle(plan.question) }] : [];
}

export function withPlan(run: Run, plan: TaskPlan, at: string): Run {
  const stamp = { stage: run.stage, minutesAgo: 0, at };
  const plans = plan.state === 'awaiting_approval' ? [planArtifact(plan.steps, plan.answers)] : [];
  return {
    ...reported(run, PLAN_REPORTS[plan.state]),
    ...planningStatus(plan),
    planning: plan,
    updatedMinAgo: 0,
    artifacts: plans.length > 0 ? [...run.artifacts.filter(({ kind }) => kind !== 'plan'), ...plans] : run.artifacts,
    events: [...run.events, ...planningEvents(run, plan)],
    stream: [...run.stream, ...planningMessage(plan).map((message) => ({ ...stamp, ...message }))],
  };
}

export function withApprovedPlan(run: Run, skipped: readonly StageId[]): Run {
  const skippedStages: readonly StageId[] = stageIds.filter((stage) => skipped.includes(stage) || run.skippedStages.includes(stage));
  return {
    ...reported(run, 'plan_approved'),
    planning: undefined,
    status: { state: 'queued' },
    question: null,
    now: 'Plan approved, waiting for a free agent',
    updatedMinAgo: 0,
    skippedStages,
    steps: run.steps.filter(({ stage }) => !stage || !skippedStages.includes(stage)),
    stage: stageIds.find((stage) => !skippedStages.includes(stage)) ?? 'review',
  };
}
