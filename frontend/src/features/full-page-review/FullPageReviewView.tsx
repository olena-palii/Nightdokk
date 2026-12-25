import type { DetailTab } from '@/domain/detailTabs';
import { PullRequestLink } from '@/features/pull-request-link/PullRequestLink';
import { prProblems } from '@/domain/format';

import type { Run } from '@/domain/types';
import { Badge, BackButton, EmptyState, PageHeadTrailing, Panel } from '@/ui';
import { RunHeadBar } from '@/features/run-head/RunHead';
import { decisionSummary, type DecisionSummary } from '@/features/quick-decision/RunDecision';
import { QuickDecision } from '@/features/quick-decision/QuickDecision';
import { limitPrompt } from '@/domain/limits';
import { RunSections } from '@/features/agents/RunSections';
import { PrReviewActions } from '@/features/pr-problems/PrReviewActions';
import { PauseButton } from '@/features/run-pause/PauseButton';
import { PausedNote } from '@/features/run-pause/PausedNote';
import { useRunsStore, type PrDecision } from '@/store/runs';

export interface FullPageReviewViewProps {
  runId: string;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  backLabel?: string;
  pinNavigation?: boolean;
  onBack: () => void;
}

export function FullPageReviewView({ runId, tab, onTabChange, backLabel = 'agents', pinNavigation, onBack }: FullPageReviewViewProps) {
  const { runs, decidePr } = useRunsStore();
  const run = runs.find(({ id }) => id === runId);

  if (!run) {
    return (
      <div className="space-y-4">
        <BackButton destination={backLabel} onBack={onBack} />
        <EmptyState>Run {runId} was not found.</EmptyState>
      </div>
    );
  }

  const summary = decisionSummary(run, tab) ?? finishedNote(run);

  return (
    <div className="run-full-view flex h-full min-h-0 flex-col gap-3" data-pinned-navigation={pinNavigation ? 'true' : undefined}>
      <div className="page-head shrink-0">
        <BackButton destination={backLabel} onBack={onBack} />
        <PageHeadTrailing />
      </div>
      <RunSections
        session={run.kind === 'job'}
        run={run}
        tab={tab}
        onTabChange={onTabChange}
        head={<RunHeadBar run={run} level={1} actions={<PauseButton run={run} />} />}
        decision={
          summary && {
            ...summary,
            quick: <QuickDecision run={run} tab={tab} onTabChange={onTabChange} />,
            expandLabel: limitPrompt(run) ? null : 'Request changes',
            content: (
              <>
                <PausedNote run={run} />
                {needsDecision(run) && <ReviewDecision run={run} onDecide={decidePr} />}
              </>
            ),
          }
        }
      />
    </div>
  );
}

function finishedNote({ pr, status }: Run): DecisionSummary | null {
  if (!pr || status.state !== 'completed') return null;
  return { text: `Pull request #${String(pr.number)} is ${pr.state}`, actionable: false, pinned: false };
}

function needsDecision(run: Run): boolean {
  if (!run.pr) return false;
  return run.status.state === 'completed' || run.pr.review === 'awaiting_you' || prProblems(run.pr).length > 0;
}

function ReviewDecision({ run, onDecide }: { run: Run; onDecide: (runId: string, decision: PrDecision) => void }) {
  return (
    <aside aria-label="Review decision" className="min-w-0">
      {run.pr ? (
        <Panel padding="md" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PullRequestLink run={run} />
            <Badge tone={run.pr.state === 'merged' ? 'done' : 'review'}>{run.pr.state}</Badge>
            <p className="min-w-0 flex-[1_1_16rem] break-words text-style-label">{run.pr.title}</p>
            <span className="text-style-caption">
              {run.pr.unavailableReason
                ? 'Checks unknown'
                : `Checks: ${String(run.pr.checks.passed)} passed, ${String(run.pr.checks.failed)} failed${run.pr.checks.pending > 0 ? `, ${String(run.pr.checks.pending)} pending` : ''}`}
            </span>
          </div>
          <div className="order-first">
            <PrReviewActions
              key={run.id}
              mode="details"
              pr={run.pr}
              base={run.base}
              blocks={run.review.blocks}
              onDecide={(decision) => onDecide(run.id, decision)}
            />
          </div>
          {run.pr.review !== 'awaiting_you' && run.status.state !== 'failed' ? <p className="text-style-body">{run.now}</p> : null}
        </Panel>
      ) : null}
    </aside>
  );
}
