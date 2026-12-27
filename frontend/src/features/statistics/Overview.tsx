import { RunFindings } from '@/features/ab-discovery/RunFindings';
import type { CohortPair } from '@/features/cohort-filter/cohortTypes';
import { GateRoad } from '@/features/gate-road/GateRoad';
import { PullRequestInsights } from '@/features/pr-insights/PullRequestInsights';
import { RunPath } from '@/features/run-path/RunPath';
import { WeekTrend } from '@/features/week-trend/WeekTrend';
import type { MergedPullRequest } from '@/domain/pullRequestInsights';
import { runCounts } from '@/domain/runCounts';
import type { Run } from '@/domain/types';
import { count } from '@/domain/usageMetrics';
import { NoRuns } from './NoRuns';

export interface OverviewProps {
  runs: readonly Run[];
  pullRequests: readonly MergedPullRequest[];
  onCompare: (pair: CohortPair) => void;
}

export function Overview({ runs, pullRequests, onCompare }: OverviewProps) {
  const counts = runCounts(runs);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {runs.length === 0 ? (
        <NoRuns />
      ) : (
        <>
          <p className="text-style-caption">
            {count(counts.working, 'run')}, {String(counts.finished)} of them finished in the selected projects.
          </p>
          <WeekTrend runs={runs} />
          <RunFindings runs={runs} onCompare={onCompare} />
          <RunPath runs={runs} />
          <GateRoad runs={runs} />
        </>
      )}
      <PullRequestInsights pullRequests={pullRequests} />
    </div>
  );
}
