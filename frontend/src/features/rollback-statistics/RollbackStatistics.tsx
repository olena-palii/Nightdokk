import { useState } from 'react';
import type { InsightPeriod } from '@/domain/pullRequestInsights';
import { ROLLBACK_PROJECT } from '@/domain/rollback';
import { changeOutcomes } from '@/domain/rollbackStats';
import { useInsightsStore } from '@/store/insights';
import { useProjectsStore } from '@/store/projects';
import { useRollbacksStore } from '@/store/rollbacks';
import { EmptyState } from '@/ui';
import { LatestRollbacks } from './LatestRollbacks';
import { RollbackProfiles } from './RollbackProfiles';
import { RollbackTrend } from './RollbackTrend';

export function RollbackStatistics() {
  const { history } = useInsightsStore();
  const { rollbacks } = useRollbacksStore();
  const { isProjectVisible } = useProjectsStore();
  const [period, setPeriod] = useState<InsightPeriod>('week');
  if (!isProjectVisible(ROLLBACK_PROJECT)) {
    return <EmptyState>Only Nightdokk has rollbacks, so only it has numbers here.</EmptyState>;
  }
  const outcomes = changeOutcomes(history, rollbacks);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <p className="text-style-caption">Nightdokk only. The tab counts rollbacks, not small mistakes that were repaired.</p>
      <RollbackTrend outcomes={outcomes} period={period} onPeriodChange={setPeriod} />
      <RollbackProfiles outcomes={outcomes} />
      <LatestRollbacks outcomes={outcomes} rollbacks={rollbacks} />
    </div>
  );
}
