import { isFinishedRun, passedGate } from './groupComparison';
import { runEnds, type RunEnds } from './scoreCards';
import { lastDays, runDay } from './runDays';
import { dayBefore } from './today';
import { runTotals } from './format';
import { flowStage, loopGate } from './stages';
import type { RunStageId } from './orchestratorRuns';
import type { Run } from './types';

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
    const gates = run.loops.map(loopGate).filter((gate): gate is ReturnGate => gate !== 'work');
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

const WEEK = 7;

function inWeek(run: Run, weeksAgo: number): boolean {
  const day = runDay(run);
  return day > dayBefore(WEEK * (weeksAgo + 1)) && day <= dayBefore(WEEK * weeksAgo);
}

export function weekTrend(runs: readonly Run[]): { now: EfficiencyMetrics; before: EfficiencyMetrics } {
  return {
    now: efficiencyMetrics(runs.filter((run) => inWeek(run, 0))),
    before: efficiencyMetrics(runs.filter((run) => inWeek(run, 1))),
  };
}

export function dailyEnds(runs: readonly Run[], days: number): ({ day: string } & RunEnds)[] {
  return lastDays(days).map((day) => ({ day, ...runEnds(runs.filter((run) => runDay(run) === day)) }));
}

export interface GateStop {
  gate: ReturnGate;
  reached: number;
  sentBack: number;
  times: number;
  share: number | null;
  reason: { text: string; count: number } | null;
}

function reachedGate(run: Run, gate: ReturnGate): boolean {
  if (run.loops.some((loop) => loopGate(loop) === gate) || flowStage(run) === gate) return true;
  return gate !== 'review' && passedGate(run, gate);
}

export function reasonLabel(reason: string): string {
  const [head, ...rest] = reason.split(':');
  return rest.length > 0 && head !== undefined && head.length <= 24 ? head : reason;
}

function commonestReason(reasons: readonly string[]): GateStop['reason'] {
  const counts = new Map<string, number>();
  for (const reason of reasons) counts.set(reasonLabel(reason), (counts.get(reasonLabel(reason)) ?? 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  const latest = reasons.at(-1);
  if (top?.[1] === 1 && latest !== undefined) return { text: reasonLabel(latest), count: 1 };
  return top ? { text: top[0], count: top[1] } : null;
}

export function gateRoad(runs: readonly Run[]): { gates: GateStop[]; weakest: ReturnGate | null } {
  const gates = RETURN_GATES.map((gate): GateStop => {
    const reached = runs.filter((run) => reachedGate(run, gate));
    const loops = runs.flatMap((run) => run.loops.filter((loop) => loopGate(loop) === gate));
    const sentBack = runs.filter((run) => run.loops.some((loop) => loopGate(loop) === gate)).length;
    return {
      gate,
      reached: reached.length,
      sentBack,
      times: loops.length,
      share: reached.length > 0 ? sentBack / reached.length : null,
      reason: commonestReason(loops.map((loop) => loop.reason)),
    };
  });
  const worst = Math.max(...gates.map((stop) => stop.share ?? -1));
  const atWorst = gates.filter((stop) => stop.share === worst && worst > 0);
  return { gates, weakest: atWorst.length === 1 ? (atWorst[0]?.gate ?? null) : null };
}
