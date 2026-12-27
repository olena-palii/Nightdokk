import { RunFindings } from '@/features/ab-discovery/RunFindings';
import type { CohortPair } from '@/features/cohort-filter/cohortTypes';
import { CheckWaits } from '@/features/check-waits/CheckWaits';
import { GateRoad } from '@/features/gate-road/GateRoad';
import { PullRequestInsights } from '@/features/pr-insights/PullRequestInsights';
import { RunPath } from '@/features/run-path/RunPath';
import { PeriodSwitch } from '@/features/period-switch/PeriodSwitch';
import { commonPeriod, samePeriod, type OverviewPeriods } from '@/features/period-switch/overviewPeriods';
import { PERIOD_WORDS } from '@/features/period-switch/periodWords';
import { PeriodTrend } from '@/features/period-trend/PeriodTrend';
import type { CheckWait } from '@/domain/checkWaits';
import { PERIOD_DAYS, type MergedPullRequest } from '@/domain/pullRequestInsights';
import { runCounts } from '@/domain/runCounts';
import { recentRuns } from '@/domain/runDays';
import type { Run } from '@/domain/types';
import { count } from '@/domain/usageMetrics';
import { NoRuns } from './NoRuns';

export interface OverviewProps {
  runs: readonly Run[];
  checkWaits: readonly CheckWait[];
  pullRequests: readonly MergedPullRequest[];
  periods: OverviewPeriods;
  onPeriodsChange: (periods: OverviewPeriods) => void;
  onCompare: (pair: CohortPair) => void;
}

export function Overview({ runs, checkWaits, pullRequests, periods, onPeriodsChange, onCompare }: OverviewProps) {
  const periodOf = <Block extends keyof OverviewPeriods>(block: Block) => ({
    period: periods[block],
    onPeriodChange: (period: OverviewPeriods[Block]) => onPeriodsChange({ ...periods, [block]: period }),
  });
  const common = commonPeriod(periods);
  const { working } = runCounts(common ? recentRuns(runs, PERIOD_DAYS[common]) : runs);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-style-caption">
          {count(working, 'run')} {common ? PERIOD_WORDS[common].now : 'of all time'}
        </p>
        <PeriodSwitch label="Period of all blocks" value={common} onChange={(period) => onPeriodsChange(samePeriod(period))} />
      </div>
      {runs.length === 0 ? (
        <NoRuns />
      ) : (
        <>
          <PeriodTrend runs={runs} {...periodOf('trend')} />
          <RunFindings runs={runs} {...periodOf('findings')} onCompare={onCompare} />
          <RunPath runs={runs} {...periodOf('ends')} />
          <GateRoad runs={runs} {...periodOf('returns')} />
        </>
      )}
      <CheckWaits waits={checkWaits} {...periodOf('waits')} />
      <PullRequestInsights pullRequests={pullRequests} {...periodOf('merges')} />
    </div>
  );
}
