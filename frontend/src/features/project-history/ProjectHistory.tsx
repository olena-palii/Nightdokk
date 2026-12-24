import { useState } from 'react';
import { formatTokens } from '@/domain/format';

import { EmptyState, Tabs } from '@/ui';
import { PullRequestInsights } from '@/features/pr-insights/PullRequestInsights';
import { HistoryEntryItem } from './HistoryEntryItem';
import { HistoryTotals } from './HistoryTotals';
import { formatDay, groupByDay, summarize, type HistoryEntry } from '@/domain/history';
import { useRunsStore } from '@/store/runs';
import { useInsightsStore } from '@/store/insights';
import { useProjectsStore } from '@/store/projects';

type HistoryTab = 'timeline' | 'insights';
const TABS = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'insights', label: 'Insights' },
] as const;

function HistoryTimeline({ entries, onOpenRun }: { entries: readonly HistoryEntry[]; onOpenRun: (runId: string) => void }) {
  const { runs } = useRunsStore();
  if (entries.length === 0) {
    return <EmptyState>No history yet. Runs appear here once an agent starts working.</EmptyState>;
  }
  return (
    <div className="grid grid-cols-1 items-start gap-6 @3xl:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="@3xl:order-last">
        <HistoryTotals
          summary={summarize(entries)}
          cleanedUp={new Set(entries.map((entry) => entry.runId).filter((id) => !runs.some((run) => run.id === id))).size}
        />
      </div>
      <div className="min-w-0 space-y-3">
        {groupByDay(entries).map((day) => (
          <section key={day.date} aria-label={formatDay(day.date)}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 pb-2">
              <h2 className="text-style-heading">{formatDay(day.date)}</h2>
              <span className="text-style-caption tabular-nums">{formatTokens(day.tokens)} tokens</span>
            </div>
            <ol>
              {day.entries.map((entry) => (
                <HistoryEntryItem key={entry.id} entry={entry} run={runs.find((run) => run.id === entry.runId)} onOpenRun={onOpenRun} />
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

export function HistoryPage({ onOpenRun }: { onOpenRun: (runId: string) => void }) {
  const { history, mergedPullRequests } = useInsightsStore();
  const { isProjectVisible } = useProjectsStore();
  const [tab, setTab] = useState<HistoryTab>('timeline');
  const visibleHistory = history.filter((entry) => isProjectVisible(entry.projectId));
  const visiblePrs = mergedPullRequests.filter((pr) => isProjectVisible(pr.projectId));

  return (
    <div className="@container space-y-4">
      <Tabs label="Project history views" tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'timeline' ? (
        <HistoryTimeline entries={visibleHistory} onOpenRun={onOpenRun} />
      ) : (
        <PullRequestInsights pullRequests={visiblePrs} />
      )}
    </div>
  );
}
