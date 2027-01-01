import type { HomeDetail as Opened } from '@/domain/route';
import type { Run } from '@/domain/types';
import { DesignBody } from '@/features/design-page/DesignBody';
import { QuestionsTab } from '@/features/manager-questions/QuestionsTab';
import { PrReviewActions } from '@/features/pr-problems/PrReviewActions';
import type { ReviewDraft } from '@/features/pr-problems/useReviewDraft';
import { RunReport } from '@/features/run-report/RunReport';
import { useDesignsStore } from '@/store/designs';
import { useManagersStore } from '@/store/managers';
import { useRunsStore } from '@/store/runs';
import { EmptyState, Portrait } from '@/ui';
import { HomePane, type PaneSize } from './HomePane';

interface PaneProps {
  size?: PaneSize;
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
      <HomePane title="Report" kind="report" {...pane}>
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
    <HomePane
      title={run.title}
      note={reportNote(run)}
      kind="report"
      link={{ label: 'Open run', to: { page: 'run', runId: run.id, tab: null } }}
      footer={footer}
      {...pane}>
      <RunReport run={run} />
    </HomePane>
  );
}

function QuestionsPane({ managerId, ...pane }: PaneProps & { managerId: string }) {
  const { managers, leads } = useManagersStore();
  const manager = [...managers, ...leads].find(({ id }) => id === managerId);
  if (!manager) {
    return (
      <HomePane title="Questions" kind="questions" {...pane}>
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
      kind="questions"
      link={{ label: 'Open manager', to: { page: 'manager', managerId: manager.id, tab: 'overview' } }}
      {...pane}>
      <QuestionsTab manager={manager} />
    </HomePane>
  );
}

function DesignPane({ designId, ...pane }: PaneProps & { designId: string }) {
  const design = useDesignsStore().designs.find(({ id }) => id === designId);
  if (!design) {
    return (
      <HomePane title="Design" kind="design" {...pane}>
        <EmptyState>There is no design {designId}.</EmptyState>
      </HomePane>
    );
  }
  return (
    <HomePane title={design.title} kind="design" link={{ label: 'Open page', to: { page: 'designs', designId } }} {...pane}>
      <DesignBody design={design} talk={pane.size ? 'beside' : 'over'} />
    </HomePane>
  );
}

export function HomeDetail({ opened, review, ...pane }: PaneProps & { opened: Opened; review: ReviewDraft }) {
  if (opened.kind === 'report') return <ReportPane key={opened.runId} runId={opened.runId} review={review} {...pane} />;
  if (opened.kind === 'design') return <DesignPane key={opened.designId} designId={opened.designId} {...pane} />;
  return <QuestionsPane key={opened.managerId} managerId={opened.managerId} {...pane} />;
}
