import { askCount, runTotals } from './format';
import type { IssueRecord, Run } from './types';

export interface Usage {
  runId: string;
  day: string;
  name: string;
  version: number;
  tokens: number;
  events: number;
  errors: number;
  reviewRejections: number;
  issues: IssueRecord[];
}

export function addUsage(rows: Usage[], row: Usage): void {
  const existing = rows.find((item) => item.runId === row.runId && item.name === row.name);
  if (!existing) {
    rows.push(row);
    return;
  }
  existing.tokens += row.tokens;
  existing.events += row.events;
  existing.errors += row.errors;
}

export function reviewRejections(run: Run): number {
  return run.loops.filter((loop) => loop.from === 'review' && !loop.byOwner && !loop.byManager).length;
}

export interface RunAverages {
  count: number;
  avgTokens: number;
  avgRounds: number;
  avgMinutes: number;
  completionRate: number;
  avgReviewRejections: number;
  avgQuestions: number;
  avgOwnerReturns: number;
}

export function runAverages(runs: readonly Run[], parts: readonly Run[] = runs): RunAverages {
  if (runs.length === 0) {
    return {
      count: 0,
      avgTokens: 0,
      avgRounds: 0,
      avgMinutes: 0,
      completionRate: 0,
      avgReviewRejections: 0,
      avgQuestions: 0,
      avgOwnerReturns: 0,
    };
  }
  const per = (total: number) => total / runs.length;
  const sum = (value: (run: Run) => number, of: readonly Run[] = runs) => of.reduce((total, run) => total + value(run), 0);
  return {
    count: runs.length,
    avgTokens: Math.round(per(sum((run) => runTotals(run).tokens, parts))),
    avgRounds: Number(per(sum((run) => run.loops.length + 1)).toFixed(1)),
    avgMinutes: Math.round(per(sum((run) => run.elapsedSec / 60, parts))),
    completionRate: Math.round(per(runs.filter((run) => run.status.state === 'completed').length) * 100),
    avgReviewRejections: Number(per(sum(reviewRejections)).toFixed(2)),
    avgQuestions: Number(per(sum(askCount)).toFixed(2)),
    avgOwnerReturns: Number(per(sum((run) => run.loops.filter((loop) => loop.byOwner).length)).toFixed(2)),
  };
}
