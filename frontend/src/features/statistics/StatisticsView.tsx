import { useState } from 'react';
import type { ReviewsPart, StatisticsTab } from '@/domain/route';
import { workingRuns } from '@/domain/runCounts';
import { CohortComparison } from '@/features/cohort-comparison/CohortComparison';
import { PROVIDER_PAIR, type CohortPair } from '@/features/cohort-filter/cohortTypes';
import { samePeriod } from '@/features/period-switch/overviewPeriods';
import { HistoryPage } from '@/features/project-history/ProjectHistory';
import { useInsightsStore } from '@/store/insights';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';
import { PageHeader, Tabs, type TabItem } from '@/ui';
import { Overview } from './Overview';
import { Profiles } from './Profiles';
import { Reviews } from './Reviews';
import { Statistics as LibraryStatistics } from './Statistics';

export interface StatisticsViewProps {
  tab: StatisticsTab;
  reviewsPart: ReviewsPart;
  onTabChange: (tab: StatisticsTab, part?: ReviewsPart) => void;
  onOpenRun: (runId: string) => void;
}

const TABS: readonly TabItem<StatisticsTab>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'definitions', label: 'Agents & Skills' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'compare', label: 'Compare' },
  { id: 'history', label: 'History' },
];

export function StatisticsView({ tab, reviewsPart, onTabChange, onOpenRun }: StatisticsViewProps) {
  const { runs } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  const { checkWaits, mergedPullRequests, skillInvocations } = useInsightsStore();
  const [pair, setPair] = useState<CohortPair>(PROVIDER_PAIR);
  const [periods, setPeriods] = useState(() => samePeriod('week'));
  const visibleRuns = workingRuns(runs.filter((run) => isProjectVisible(run.projectId)));
  const compare = (next: CohortPair) => {
    setPair(next);
    onTabChange('compare');
  };

  return (
    <section aria-label="Statistics" className="space-y-4">
      <PageHeader title="Statistics" />
      <Tabs placement="head" label="Statistics sections" tabs={TABS} value={tab} onChange={(next) => onTabChange(next)} />

      {tab === 'overview' ? (
        <Overview
          runs={visibleRuns}
          checkWaits={checkWaits.filter((wait) => isProjectVisible(wait.projectId))}
          pullRequests={mergedPullRequests.filter((pr) => isProjectVisible(pr.projectId))}
          periods={periods}
          onPeriodsChange={setPeriods}
          onCompare={compare}
        />
      ) : null}
      {tab === 'profiles' ? <Profiles runs={visibleRuns} /> : null}
      {tab === 'definitions' ? <LibraryStatistics name={null} /> : null}
      {tab === 'reviews' ? <Reviews part={reviewsPart} onPartChange={(part) => onTabChange('reviews', part)} /> : null}
      {tab === 'compare' ? (
        <CohortComparison
          runs={visibleRuns}
          skillInvocations={skillInvocations}
          filterA={pair.a}
          filterB={pair.b}
          onChangeA={(a) => setPair((current) => ({ ...current, a }))}
          onChangeB={(b) => setPair((current) => ({ ...current, b }))}
        />
      ) : null}
      {tab === 'history' ? <HistoryPage onOpenRun={onOpenRun} /> : null}
    </section>
  );
}
