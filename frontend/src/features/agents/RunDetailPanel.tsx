import type { DetailTab } from '@/domain/detailTabs';
import { isOwnRun } from '@/domain/format';
import { useState } from 'react';

import type { Run } from '@/domain/types';
import { Button, Dialog } from '@/ui';
import { PrReviewActions } from '@/features/pr-problems/PrReviewActions';
import type { UncommittedFilter } from '@/features/run-changes/RunChanges';
import { PauseButton } from '@/features/run-pause/PauseButton';
import { PausedNote } from '@/features/run-pause/PausedNote';
import { RunHeadBar } from '@/features/run-head/RunHead';
import { decisionSummary } from '@/features/quick-decision/RunDecision';
import { QuickDecision } from '@/features/quick-decision/QuickDecision';
import { limitPrompt } from '@/domain/limits';
import { RunSections } from './RunSections';
import { useRunsStore } from '@/store/runs';
import { canCancelRun } from '@/domain/runState';

export interface RunDetailPanelProps {
  run: Run;
  session: boolean;
  detailTab: DetailTab;
  onDetailTabChange: (tab: DetailTab) => void;
  uncommittedFilter?: UncommittedFilter;
  onClose: () => void;
  onOpenFullPage: () => void;
}

function CancelRunButton({ run }: { run: Run }) {
  const [confirming, setConfirming] = useState(false);
  const { cancelRun } = useRunsStore();
  const close = () => setConfirming(false);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Cancel
      </Button>
      <Dialog
        open={confirming}
        title="Cancel run?"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Keep run
            </Button>
            <Button variant="secondary" onClick={() => cancelRun(run.id)}>
              Cancel run
            </Button>
          </>
        }>
        <p className="text-style-subheading">{run.title}</p>
        <p className="mt-2 text-style-body">This will stop {run.id}. You can still view its history, but you won’t be able to resume it.</p>
      </Dialog>
    </>
  );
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
  const { decidePr } = useRunsStore();

  const head = (
    <RunHeadBar
      run={run}
      actions={
        <>
          <PauseButton run={run} />
          {isOwnRun(run) && canCancelRun(run) && <CancelRunButton key={run.id} run={run} />}
          <Button variant="secondary" size="sm" onClick={onOpenFullPage}>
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
      {run.status.state === 'paused_user' ? (
        <div className="border-b border-divider bg-surface-subtle px-4 py-3">
          <PausedNote run={run} />
        </div>
      ) : null}

      {run.pr && (
        <PrReviewActions
          key={run.id}
          mode="details"
          pr={run.pr}
          base={run.base}
          blocks={run.review.blocks}
          onDecide={(decision) => decidePr(run.id, decision)}
        />
      )}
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
          quick: <QuickDecision run={run} tab={detailTab} onTabChange={onDetailTabChange} />,
          expandLabel: limitPrompt(run) ? null : 'Request changes',
        }
      }
      uncommittedFilter={uncommittedFilter}
    />
  );
}
