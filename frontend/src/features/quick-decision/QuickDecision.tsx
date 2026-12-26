import { limitPrompt } from '@/domain/limits';
import type { DetailTab } from '@/domain/detailTabs';
import type { Run } from '@/domain/types';
import { conflictFix, conflictFixLabel } from '@/features/pr-problems/PrReviewActions';
import { useRunsStore } from '@/store/runs';
import { Button } from '@/ui';

function LimitButtons({ run, label }: { run: Run; label: string }) {
  const { continueRun, cancelRun } = useRunsStore();
  return (
    <>
      <Button size="sm" variant="primary" onClick={() => continueRun(run.id)}>
        {label}
      </Button>
      <Button size="sm" variant="secondary" onClick={() => cancelRun(run.id)}>
        Stop the run
      </Button>
    </>
  );
}

function ReviewButton({ run }: { run: Run }) {
  const { decidePr } = useRunsStore();
  const { pr } = run;
  if (!pr) return null;
  const fix = conflictFix(pr, run.base, run.review.blocks);
  if (fix) {
    return (
      <Button size="sm" variant="primary" onClick={() => decidePr(run.id, fix)}>
        {conflictFixLabel(run.review.blocks)}
      </Button>
    );
  }
  if (pr.state !== 'open' || pr.conflict || pr.unavailableReason !== null) return null;
  return (
    <Button size="sm" variant="success" onClick={() => decidePr(run.id, { kind: 'approved' })}>
      Approve &amp; merge
    </Button>
  );
}

const OPENS = { waiting_input: { tab: 'chat', label: 'Answer in chat' }, failed: { tab: 'stream', label: 'Open stream' } } as const;

export function QuickDecision({ run, tab, onTabChange }: { run: Run; tab: DetailTab; onTabChange: (tab: DetailTab) => void }) {
  const limit = limitPrompt(run);
  if (limit) return <LimitButtons run={run} label={limit.continueLabel} />;
  if (run.pr?.review === 'awaiting_you') return <ReviewButton run={run} />;
  const { state } = run.status;
  const opens = state === 'waiting_input' || state === 'failed' ? OPENS[state] : null;
  if (!opens || opens.tab === tab) return null;
  return (
    <Button size="sm" variant="primary" onClick={() => onTabChange(opens.tab)}>
      {opens.label}
    </Button>
  );
}
