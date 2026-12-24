import { waitMinutes } from './efficiency';
import { isFinishedRun } from './groupComparison';
import type { RunStageId } from './orchestratorRuns';
import { STEP_STAGE } from './stages';
import type { Run } from './types';

export const SPEND_STAGES = ['work', 'checks', 'agent_review'] as const satisfies readonly RunStageId[];
export type SpendStage = (typeof SPEND_STAGES)[number];
export const TIME_PARTS = [...SPEND_STAGES, 'waiting'] as const;
export type TimePart = (typeof TIME_PARTS)[number];

export interface ProfileSpend {
  profile: string;
  finished: number;
  accepted: number;
  tokens: number;
  tokensByStage: Record<SpendStage, number>;
  tokensPerAccepted: number | null;
  minutes: number;
  minutesByPart: Record<TimePart, number>;
  minutesPerAccepted: number | null;
}

function spendStage(stage: Run['stage'] | undefined): SpendStage {
  const gate = stage ? STEP_STAGE[stage] : 'work';
  return gate === 'review' ? 'agent_review' : gate;
}

function profileSpend(profile: string, finished: readonly Run[]): ProfileSpend {
  const tokensByStage: Record<SpendStage, number> = { work: 0, checks: 0, agent_review: 0 };
  const minutesByPart: Record<TimePart, number> = { work: 0, checks: 0, agent_review: 0, waiting: 0 };
  for (const step of finished.flatMap((run) => run.steps).filter((item) => item.state !== 'pending')) {
    tokensByStage[spendStage(step.stage)] += step.tokens;
    minutesByPart[spendStage(step.stage)] += step.minutes;
  }
  minutesByPart.waiting = finished.reduce((sum, run) => sum + waitMinutes(run), 0);
  const minutes = TIME_PARTS.reduce((sum, part) => sum + minutesByPart[part], 0);
  const tokens = SPEND_STAGES.reduce((sum, stage) => sum + tokensByStage[stage], 0);
  const accepted = finished.filter((run) => run.status.state === 'completed').length;
  return {
    profile,
    finished: finished.length,
    accepted,
    tokens,
    tokensByStage,
    tokensPerAccepted: accepted > 0 ? Math.round(tokens / accepted) : null,
    minutes,
    minutesByPart,
    minutesPerAccepted: accepted > 0 ? Math.round(minutes / accepted) : null,
  };
}

export function stageSpend(runs: readonly Run[]): ProfileSpend[] {
  const byProfile = new Map<string, Run[]>();
  for (const run of runs.filter(isFinishedRun)) byProfile.set(run.profile, [...(byProfile.get(run.profile) ?? []), run]);
  return [...byProfile]
    .map(([profile, finished]) => profileSpend(profile, finished))
    .sort((a, b) => (a.tokensPerAccepted ?? Infinity) - (b.tokensPerAccepted ?? Infinity) || a.profile.localeCompare(b.profile));
}
