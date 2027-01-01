import { EmptyState, PageHeader } from '@/ui';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { HistoryTotals } from './HistoryTotals';
import { Timeline } from './Timeline';
import { summarize, type HistoryEntry } from '@/domain/history';
import { timeline, type Rollback } from '@/domain/rollback';
import { useRunsStore } from '@/store/runs';
import { useInsightsStore } from '@/store/insights';
import { useProjectsStore } from '@/store/projects';
import { useRollbacksStore } from '@/store/rollbacks';

function UpdateWaits({ rollbacks }: { rollbacks: readonly Rollback[] }) {
  const { installedAt } = useRollbacksStore();
  const waiting = rollbacks.filter((rollback) => `${rollback.date} ${rollback.time}` > installedAt).length;
  if (waiting === 0) return null;
  return (
    <p role="status" className="text-style-body">
      {waiting === 1 ? '1 rollback waits' : `${String(waiting)} rollbacks wait`} for the next update.{' '}
      <RecordLink to={{ page: 'settings', section: 'update' }}>Open Update</RecordLink>
    </p>
  );
}

function History({
  entries,
  rollbacks,
  onOpenRun,
}: {
  entries: readonly HistoryEntry[];
  rollbacks: readonly Rollback[];
  onOpenRun: (runId: string) => void;
}) {
  const { runs } = useRunsStore();
  const { since } = useRollbacksStore();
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
      <Timeline days={timeline(entries, rollbacks, since)} onOpenRun={onOpenRun} />
    </div>
  );
}

export function HistoryPage({ onOpenRun }: { onOpenRun: (runId: string) => void }) {
  const { history } = useInsightsStore();
  const { rollbacks } = useRollbacksStore();
  const { isProjectVisible } = useProjectsStore();
  const shown = rollbacks.filter((rollback) => isProjectVisible(rollback.projectId));

  return (
    <section aria-label="Project history" className="@container space-y-4">
      <PageHeader title="Project history" />
      <UpdateWaits rollbacks={shown} />
      <History entries={history.filter((entry) => isProjectVisible(entry.projectId))} rollbacks={shown} onOpenRun={onOpenRun} />
    </section>
  );
}
