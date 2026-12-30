import { compareGroups, isFinishedRun, type GroupShares } from './groupComparison';
import { runDay } from './runDays';
import { dayBefore } from './today';
import { modelName, type Run } from './types';

export const TREND_DAYS = 7;

export interface RunEnds {
  firstRound: number;
  sentBack: number;
  failed: number;
}

interface CardBase<A extends string> {
  group: A;
  model: string;
  finished: number;
  ends: RunEnds;
}

export interface ScoredCard<A extends string> extends CardBase<A> {
  kind: 'scored';
  rank: number;
  tiedRank: boolean;
  score: number;
  comparison: GroupShares<A>;
  trend: number | null;
}

export interface UnscoredCard<A extends string> extends CardBase<A> {
  kind: 'too_few';
}

export type ScoreCard<A extends string> = ScoredCard<A> | UnscoredCard<A>;

export function overallScore(comparison: GroupShares): number | null {
  const shares = comparison.shares.flatMap(({ share }) => (share === null ? [] : [share]));
  return shares.length === 0 ? null : Math.round((100 * shares.reduce((sum, share) => sum + share, 0)) / shares.length);
}

export function runEnds(runs: readonly Run[]): RunEnds {
  const finished = runs.filter(isFinishedRun);
  return {
    firstRound: finished.filter((run) => run.status.state === 'completed' && run.loops.length === 0).length,
    sentBack: finished.filter((run) => run.status.state === 'completed' && run.loops.length > 0).length,
    failed: finished.filter((run) => run.status.state === 'failed').length,
  };
}

function mainModel(runs: readonly Run[]): string {
  const counts = new Map<string, number>();
  for (const run of runs) {
    const name = modelName(run.model, run.modelVersion);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return top ? top[0] : '—';
}

function scoresOf<A extends string>(runs: readonly Run[], groupOf: (run: Run) => A): Map<A, number> {
  const scores = new Map<A, number>();
  for (const comparison of compareGroups(runs, groupOf).compared) {
    const score = overallScore(comparison);
    if (score !== null) scores.set(comparison.group, score);
  }
  return scores;
}

export function scoreCards<A extends string>(runs: readonly Run[], groupOf: (run: Run) => A, groups: readonly A[] = []): ScoreCard<A>[] {
  const { compared, tooFew } = compareGroups(runs, groupOf, groups);
  const cutoff = dayBefore(TREND_DAYS);
  const before = scoresOf(
    runs.filter((run) => runDay(run) <= cutoff),
    groupOf,
  );
  const runsOf = (group: A) => runs.filter((run) => groupOf(run) === group);
  const base = (group: A, finished: number): CardBase<A> => ({
    group,
    model: mainModel(runsOf(group)),
    finished,
    ends: runEnds(runsOf(group)),
  });
  const scored = compared
    .map((comparison) => ({ comparison, score: overallScore(comparison) ?? 0 }))
    .sort((a, b) => b.score - a.score || a.comparison.group.localeCompare(b.comparison.group));
  const cards: ScoreCard<A>[] = scored.map(({ comparison, score }) => {
    const earlier = before.get(comparison.group);
    const rank = 1 + scored.filter((other) => other.score > score).length;
    return {
      ...base(comparison.group, comparison.finished),
      kind: 'scored',
      rank,
      tiedRank: scored.filter((other) => other.score === score).length > 1,
      score,
      comparison,
      trend: earlier === undefined ? null : score - earlier,
    };
  });
  return [...cards, ...tooFew.map(({ group, finished }): UnscoredCard<A> => ({ ...base(group, finished), kind: 'too_few' }))];
}
