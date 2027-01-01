import type { HomeDetail as Opened } from '@/domain/route';
import type { Run } from '@/domain/types';
import { QuestionsTab } from '@/features/manager-questions/QuestionsTab';
import { PrReviewActions } from '@/features/pr-problems/PrReviewActions';
import type { ReviewDraft } from '@/features/pr-problems/useReviewDraft';
import { RunReport } from '@/features/run-report/RunReport';
import { useManagersStore } from '@/store/managers';
import { useRunsStore } from '@/store/runs';
import { EmptyState, Portrait } from '@/ui';
import { HomePane } from './HomePane';

interface PaneProps {
  beside: boolean;
  onClose: () => void;
}

function reportNote({ pr, loops }: Run): string {
  const rounds = loops.filter(({ from }) => from === 'review').length + 1;
  const failed = pr?.checks.failed ?? 0;
  const checks = failed > 0 ? `${String(failed)} checks failed` : 'checks passed';
  return `Report · ${checks} · ${String(rounds)} ${rounds === 1 ? 'round' : 'rounds'} of review`;
}

function ReportPane({ runId, review, ...pane }: PaneProps & { runId: string; review: ReviewDraft }) {
  const { runs } = useRunsStore();
  const run = runs.find(({ id }) => id === runId);
  if (!run) {
    return (
      <HomePane title="Report" {...pane}>
        <EmptyState>Run {runId} was not found.</EmptyState>
      </HomePane>
    );
  }
  const { pr } = run;
  const footer =
    pr?.review === 'awaiting_you' && !run.archived ? (
      <PrReviewActions
        mode="full"
        pr={pr}
        base={run.base}
        blocks={run.review.blocks}
        comment={review.comment}
        onCommentChange={review.setComment}
        onDecide={review.decide}
      />
    ) : null;
  return (
    <HomePane title={run.title} note={reportNote(run)} footer={footer} {...pane}>
      <RunReport run={run} />
    </HomePane>
  );
}

function QuestionsPane({ managerId, ...pane }: PaneProps & { managerId: string }) {
  const { managers, leads } = useManagersStore();
  const manager = [...managers, ...leads].find(({ id }) => id === managerId);
  if (!manager) {
    return (
      <HomePane title="Questions" {...pane}>
        <EmptyState>There is no such manager.</EmptyState>
      </HomePane>
    );
  }
  const count = manager.questions.length;
  return (
    <HomePane
      title={
        <span className="flex items-center gap-1.5">
          <Portrait emoji={manager.emoji} small />
          {manager.name} · {count} {count === 1 ? 'question' : 'questions'}
        </span>
      }
      {...pane}>
      <QuestionsTab manager={manager} />
    </HomePane>
  );
}

export function HomeDetail({ opened, review, ...pane }: PaneProps & { opened: Opened; review: ReviewDraft }) {
  return opened.kind === 'report' ? (
    <ReportPane key={opened.runId} runId={opened.runId} review={review} {...pane} />
  ) : (
    <QuestionsPane key={opened.managerId} managerId={opened.managerId} {...pane} />
  );
}
