import type { DetailTab } from '@/domain/detailTabs';
import { PullRequestLink } from '@/features/pull-request-link/PullRequestLink';

import type { Run } from '@/domain/types';
import { Badge, BackRow, EmptyState, PageHeadTrailing, Panel } from '@/ui';
import { RunHeadBar } from '@/features/run-head/RunHead';
import { decisionSummary, type DecisionSummary } from '@/features/quick-decision/RunDecision';
import { QuickDecision } from '@/features/quick-decision/QuickDecision';
import { limitPrompt } from '@/domain/limits';
import { CancelRunButton } from '@/features/agents/CancelRunButton';
import { ArchiveSessionButton } from '@/features/agents/ArchiveSessionButton';
import { RunSections } from '@/features/agents/RunSections';
import { RunReviewActions } from '@/features/pr-problems/RunReviewActions';
import { useReviewDraft, type ReviewDraft } from '@/features/pr-problems/useReviewDraft';
import { PauseButton } from '@/features/run-pause/PauseButton';
import { PausedNote } from '@/features/run-pause/PausedNote';
import { useRunsStore } from '@/store/runs';

export interface FullPageReviewViewProps {
  runId: string;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  backLabel?: string;
  onBack: () => void;
}

export function FullPageReviewView({ runId, tab, onTabChange, backLabel = 'agents', onBack }: FullPageReviewViewProps) {
  const { runs, agentSessions } = useRunsStore();
  const review = useReviewDraft(runId);
  const run = [...runs, ...agentSessions].find(({ id }) => id === runId);

  if (!run) {
    return (
      <div className="space-y-4">
        <BackRow destination={backLabel} onBack={onBack} />
        <EmptyState>Run {runId} was not found.</EmptyState>
      </div>
    );
  }

  const summary = decisionSummary(run, tab) ?? finishedNote(run);

  return (
    <div className="run-full-view flex h-full min-h-0 flex-col gap-3">
      <BackRow destination={backLabel} onBack={onBack} trailing={<PageHeadTrailing />} />
      <RunSections
        session={run.kind === 'job'}
        run={run}
        tab={tab}
        onTabChange={onTabChange}
        head={
          <RunHeadBar
            run={run}
            level={1}
            actions={
              <>
                <PauseButton run={run} />
                <CancelRunButton key={run.id} run={run} />
                <ArchiveSessionButton key={`archive-${run.id}`} run={run} />
              </>
            }
          />
        }
        decision={
          summary && {
            ...summary,
            quick: <QuickDecision run={run} review={review} tab={tab} onTabChange={onTabChange} />,
            expandLabel: limitPrompt(run) ? null : 'Request changes',
            content: (
              <>
                <PausedNote run={run} />
                {needsDecision(run) && <ReviewDecision run={run} review={review} />}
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
  return run.status.state === 'completed' || run.pr.review === 'awaiting_you';
}

function ReviewDecision({ run, review }: { run: Run; review: ReviewDraft }) {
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
            <RunReviewActions key={run.id} run={run} review={review} />
          </div>
          {run.pr.review !== 'awaiting_you' && run.status.state !== 'failed' ? <p className="text-style-body">{run.now}</p> : null}
        </Panel>
      ) : null}
    </aside>
  );
}
