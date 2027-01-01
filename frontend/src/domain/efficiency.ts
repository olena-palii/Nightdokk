import { isFinishedRun } from './groupComparison';
import { runEnds, type RunEnds } from './scoreCards';
import { periodRanges, type InsightPeriod, type PeriodRange } from './pullRequestInsights';
import { runDay } from './runDays';
import { dayBefore } from './today';
import { runTotals } from './format';
import { loopGate } from './stages';
import type { RunStageId } from './orchestratorRuns';
import type { PullRequestCondition, Run } from './types';

export const RETURN_GATES = ['checks', 'agent_review', 'review'] as const satisfies readonly RunStageId[];
export type ReturnGate = (typeof RETURN_GATES)[number];

export interface EfficiencyMetrics {
  runs: number;
  finished: number;
  firstRound: number;
  avgRounds: number;
  tokens: number;
  finishedTokens: number;
  workMinutes: number;
  waitMinutes: number;
  returns: Record<ReturnGate, { times: number; runs: number }>;
}

export function waitMinutes(run: Run): number {
  let wait = 0;
  let askedAt: number | null = null;
  for (const event of run.events) {
    if (event.kind === 'ask') askedAt = event.atMin;
    else if (event.kind === 'reply' && askedAt !== null) {
      wait += Math.max(1, event.atMin - askedAt);
      askedAt = null;
    }
  }
  return run.status.state === 'waiting_input' ? wait + run.updatedMinAgo : wait;
}

function returnsByGate(runs: readonly Run[]): EfficiencyMetrics['returns'] {
  const returns: EfficiencyMetrics['returns'] = {
    checks: { times: 0, runs: 0 },
    agent_review: { times: 0, runs: 0 },
    review: { times: 0, runs: 0 },
  };
  for (const run of runs) {
    const gates = run.loops
      .filter((loop) => !loop.byManager)
      .map(loopGate)
      .filter((gate): gate is ReturnGate => gate !== 'work');
    for (const gate of gates) returns[gate].times += 1;
    for (const gate of new Set(gates)) returns[gate].runs += 1;
  }
  return returns;
}

const sum = (runs: readonly Run[], value: (run: Run) => number) => runs.reduce((total, run) => total + value(run), 0);

export function efficiencyMetrics(runs: readonly Run[]): EfficiencyMetrics {
  const finished = runs.filter(isFinishedRun);
  return {
    runs: runs.length,
    finished: finished.length,
    firstRound: finished.filter((run) => run.status.state === 'completed' && run.loops.length === 0).length,
    avgRounds: finished.length > 0 ? Number((sum(finished, (run) => run.loops.length + 1) / finished.length).toFixed(1)) : 0,
    tokens: sum(runs, (run) => runTotals(run).tokens),
    finishedTokens: sum(finished, (run) => runTotals(run).tokens),
    workMinutes: Math.round(sum(runs, (run) => run.elapsedSec / 60)),
    waitMinutes: sum(runs, waitMinutes),
    returns: returnsByGate(runs),
  };
}

function inPeriod(run: Run, days: number, periodsAgo: number): boolean {
  const day = runDay(run);
  return day > dayBefore(days * (periodsAgo + 1)) && day <= dayBefore(days * periodsAgo);
}

export function periodTrend(runs: readonly Run[], days: number): { now: EfficiencyMetrics; before: EfficiencyMetrics } {
  return {
    now: efficiencyMetrics(runs.filter((run) => inPeriod(run, days, 0))),
    before: efficiencyMetrics(runs.filter((run) => inPeriod(run, days, 1))),
  };
}

export type EndsBucket = PeriodRange & RunEnds;

export function endsByPeriod(runs: readonly Run[], period: InsightPeriod): EndsBucket[] {
  return periodRanges(period).map((range) => ({
    ...range,
    ...runEnds(runs.filter((run) => runDay(run) >= range.start && runDay(run) <= range.end)),
  }));
}

export interface GateStop {
  gate: ReturnGate;
  times: number;
  share: number | null;
}

export interface GateRoad {
  gates: GateStop[];
  returns: number;
  beforeYou: number;
  checks: Record<PullRequestCondition, number>;
}

export function gateRoad(runs: readonly Run[]): GateRoad {
  const byGate = returnsByGate(runs);
  const returns = RETURN_GATES.reduce((total, gate) => total + byGate[gate].times, 0);
  const gates = RETURN_GATES.map((gate): GateStop => {
    const { times } = byGate[gate];
    return {
      gate,
      times,
      share: returns > 0 ? times / returns : null,
    };
  });
  const checks: GateRoad['checks'] = { ci: 0, conflict: 0, comments: 0 };
  for (const loop of runs.flatMap((run) => run.loops)) {
    if (loopGate(loop) === 'checks') checks[loop.unmet ?? 'ci'] += 1;
  }
  return { gates, returns, beforeYou: returns - byGate.review.times, checks };
}
