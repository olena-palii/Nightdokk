import type { DetailTab } from '@/domain/detailTabs';

import type { Run } from '@/domain/types';
import { Button } from '@/ui';
import { RunReviewActions } from '@/features/pr-problems/RunReviewActions';
import { useReviewDraft } from '@/features/pr-problems/useReviewDraft';
import type { UncommittedFilter } from '@/features/run-changes/RunChanges';
import { PauseButton } from '@/features/run-pause/PauseButton';
import { PausedNote } from '@/features/run-pause/PausedNote';
import { RunHeadBar } from '@/features/run-head/RunHead';
import { decisionSummary } from '@/features/quick-decision/RunDecision';
import { QuickDecision } from '@/features/quick-decision/QuickDecision';
import { limitPrompt } from '@/domain/limits';
import { RunSections } from './RunSections';
import { CancelRunButton } from './CancelRunButton';
import { ArchiveSessionButton } from './ArchiveSessionButton';

export interface RunDetailPanelProps {
  run: Run;
  session: boolean;
  detailTab: DetailTab;
  onDetailTabChange: (tab: DetailTab) => void;
  uncommittedFilter?: UncommittedFilter;
  onClose: () => void;
  onOpenFullPage: () => void;
}

export function RunDetailPanel({
  run,
  session,
  detailTab,
  onDetailTabChange,
  uncommittedFilter,
  onClose,
  onOpenFullPage,
}: RunDetailPanelProps) {
  const review = useReviewDraft(run.id);

  const head = (
    <RunHeadBar
      run={run}
      actions={
        <>
          <PauseButton run={run} />
          <CancelRunButton key={run.id} run={run} />
          <ArchiveSessionButton key={`archive-${run.id}`} run={run} />
          <Button variant="secondary" size="sm" className="no-split:hidden" onClick={onOpenFullPage}>
            Full view
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close run details">
            Close
          </Button>
        </>
      }
    />
  );
  const summary = decisionSummary(run, detailTab);
  const content = (
    <>
      {run.status.state === 'paused_user' && !run.archived ? (
        <div className="border-b border-divider bg-surface-subtle px-4 py-3">
          <PausedNote run={run} />
        </div>
      ) : null}

      <RunReviewActions key={run.id} run={run} review={review} />
    </>
  );
  return (
    <RunSections
      run={run}
      tab={detailTab}
      onTabChange={onDetailTabChange}
      session={session}
      head={head}
      decision={
        summary && {
          ...summary,
          content,
          quick: <QuickDecision run={run} review={review} tab={detailTab} onTabChange={onDetailTabChange} />,
          expandLabel: limitPrompt(run) ? null : 'Request changes',
        }
      }
      uncommittedFilter={uncommittedFilter}
    />
  );
}
