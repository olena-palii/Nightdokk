import type { StatisticsTab } from '@/domain/route';
import { Statistics as LibraryStatistics } from './Statistics';
import { HistoryPage } from '@/features/project-history/ProjectHistory';
import { PageHeader, Tabs, type TabItem } from '@/ui';
import { EfficiencyDigest } from './EfficiencyDigest';
import { ReviewReports } from '@/features/review-reports/ReviewReports';
import { ReviewCost } from '@/features/review-cost/ReviewCost';

export interface StatisticsViewProps {
  tab: StatisticsTab;
  onTabChange: (tab: StatisticsTab) => void;
  onOpenRun: (runId: string) => void;
  discoverPanel: React.ReactNode;
}

const TABS: readonly TabItem<StatisticsTab>[] = [
  { id: 'efficiency', label: 'Efficiency' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'review-cost', label: 'Review cost' },
  { id: 'history', label: 'Project History' },
  { id: 'definitions', label: 'Agents & Skills' },
  { id: 'discover', label: 'Compare & Discover' },
];

export function StatisticsView({ tab, onTabChange, onOpenRun, discoverPanel }: StatisticsViewProps) {
  return (
    <section aria-label="Statistics" className="space-y-4">
      <PageHeader title="Statistics" />
      <Tabs placement="head" label="Statistics sections" tabs={TABS} value={tab} onChange={onTabChange} />

      {tab === 'efficiency' ? <EfficiencyDigest /> : null}
      {tab === 'reviews' ? <ReviewReports /> : null}
      {tab === 'review-cost' ? <ReviewCost /> : null}
      {tab === 'history' ? <HistoryPage onOpenRun={onOpenRun} /> : null}
      {tab === 'definitions' ? <LibraryStatistics name={null} /> : null}
      {tab === 'discover' ? discoverPanel : null}
    </section>
  );
}
