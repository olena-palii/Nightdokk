import { runTotals } from './format';
import { STEP_STAGE, loopGate } from './stages';
import { RUN_STAGES, type RunStageId } from './orchestratorRuns';
import { stageIds, type Run } from './types';

export const MIN_COMPARED_RUNS = 3;

export type ComparisonAxisId = 'checks' | 'agent_review' | 'owner' | 'no_ask' | 'budget';

interface AxisRule {
  short: string;
  label: string;
  counts: (run: Run) => boolean;
  good: (run: Run) => boolean;
}

export function isFinishedRun(run: Run): boolean {
  return run.status.state === 'completed' || run.status.state === 'failed';
}

export function gateSkipped(run: Run, gate: RunStageId): boolean {
  return stageIds.filter((step) => STEP_STAGE[step] === gate).every((step) => run.skippedStages.includes(step));
}

function firstRoundEnd(run: Run): number {
  const [first] = run.loops;
  if (first) return RUN_STAGES.indexOf(loopGate(first));
  return run.status.state === 'completed' ? RUN_STAGES.length : RUN_STAGES.indexOf(STEP_STAGE[run.stage]);
}

export function passedGate(run: Run, gate: RunStageId): boolean {
  if (gateSkipped(run, gate)) return false;
  return run.status.state === 'completed' || RUN_STAGES.indexOf(gate) < RUN_STAGES.indexOf(STEP_STAGE[run.stage]);
}

const passedFirstRound = (gate: RunStageId) => (run: Run) => RUN_STAGES.indexOf(gate) < firstRoundEnd(run);
const isWaitingForOwner = (run: Run) => run.pr?.review === 'awaiting_you';

function withinBudget(run: Run): boolean {
  const { budget } = run;
  if (!budget) return false;
  const totals = runTotals(run);
  return (budget.unit === 'usd' ? totals.costUsd : totals.tokens) <= budget.max;
}

export const COMPARISON_AXES: Record<ComparisonAxisId, AxisRule> = {
  no_ask: {
    short: 'No questions',
    label: 'Finished without asking you anything',
    counts: isFinishedRun,
    good: (run) => !run.events.some((event) => event.kind === 'ask'),
  },
  budget: {
    short: 'In budget',
    label: 'Finished inside its budget',
    counts: (run) => isFinishedRun(run) && run.budget !== null,
    good: withinBudget,
  },
  checks: {
    short: 'Checks, 1st round',
    label: 'Passed Checks on the first round',
    counts: (run) => isFinishedRun(run) && !gateSkipped(run, 'checks'),
    good: passedFirstRound('checks'),
  },
  agent_review: {
    short: 'Agent review, 1st round',
    label: 'Passed Agent review on the first round',
    counts: (run) => isFinishedRun(run) && !gateSkipped(run, 'agent_review'),
    good: passedFirstRound('agent_review'),
  },
  owner: {
    short: 'Your review, no changes',
    label: 'Passed your review without a request for changes',
    counts: (run) => isFinishedRun(run) && !isWaitingForOwner(run),
    good: (run) => run.status.state === 'completed' && !run.loops.some((loop) => loop.byOwner),
  },
};

export const COMPARISON_AXIS_IDS = Object.keys(COMPARISON_AXES) as ComparisonAxisId[];

export interface AxisShare {
  axis: ComparisonAxisId;
  good: number;
  of: number;
  share: number | null;
}

export interface GroupShares<A extends string = string> {
  group: A;
  finished: number;
  shares: readonly AxisShare[];
}

export interface GroupComparison<A extends string = string> {
  compared: readonly GroupShares<A>[];
  tooFew: readonly { group: A; finished: number }[];
}

function groupShares<A extends string>(group: A, finished: readonly Run[]): GroupShares<A> {
  const shares = COMPARISON_AXIS_IDS.map((axis): AxisShare => {
    const judged = finished.filter(COMPARISON_AXES[axis].counts);
    const good = judged.filter(COMPARISON_AXES[axis].good).length;
    return { axis, good, of: judged.length, share: judged.length > 0 ? good / judged.length : null };
  });
  return { group, finished: finished.length, shares };
}

export function compareGroups<A extends string>(
  runs: readonly Run[],
  groupOf: (run: Run) => A,
  groups: readonly A[] = [],
): GroupComparison<A> {
  const byGroup = new Map<A, Run[]>(groups.map((group) => [group, []]));
  for (const run of runs.filter(isFinishedRun)) byGroup.set(groupOf(run), [...(byGroup.get(groupOf(run)) ?? []), run]);
  const all = [...byGroup].map(([group, finished]) => groupShares(group, finished));
  const order = (a: GroupShares<A>, b: GroupShares<A>) => b.finished - a.finished || a.group.localeCompare(b.group);
  return {
    compared: all.filter((item) => item.finished >= MIN_COMPARED_RUNS).sort(order),
    tooFew: all
      .filter((item) => item.finished < MIN_COMPARED_RUNS)
      .sort(order)
      .map(({ group, finished }) => ({ group, finished })),
  };
}
