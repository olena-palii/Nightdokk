import { CopyButton } from './CopyButton';
import { PullRequestLink } from '@/features/pull-request-link/PullRequestLink';
import { hasWorktree } from '@/domain/format';
import type { PullRequestSummary, Run } from '@/domain/types';
import { Badge, type StatusTone } from '@/ui';
import { RunStory } from '@/features/agent-stages/RunStory';
import { BoardTaskField } from '@/features/board-task-field/BoardTaskField';
import { RunArtifacts } from '@/features/run-artifacts/RunArtifacts';
import { RunProof } from '@/features/run-proof/RunProof';
import { Fact } from './Fact';
import { RunAgentCard } from '@/features/run-head/RunHead';
import { RunFindings } from './RunFindings';
import { RunTags } from './RunTags';

const PR_TONE: Record<PullRequestSummary['state'], StatusTone> = {
  draft: 'quiet',
  open: 'run',
  merged: 'done',
};

function PullRequestChecks({ pr }: { pr: PullRequestSummary }) {
  if (pr.unavailableReason) return <span className="text-style-caption">Checks unknown</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-3 text-style-caption">
      <span className="text-success-text">{pr.checks.passed} passed</span>
      {pr.checks.failed > 0 ? <span className="text-danger-text">{pr.checks.failed} failed</span> : null}
      {pr.checks.pending > 0 ? <span>{pr.checks.pending} pending</span> : null}
    </span>
  );
}

interface RunOverviewProps {
  run: Run;
  onTabChange: (tab: 'report' | 'stream') => void;
  onOpenPlan: () => void;
}

export function RunOverview({ run, onTabChange, onOpenPlan }: RunOverviewProps) {
  const dirty = run.files.some((file) => file.uncommitted);
  return (
    <div className="space-y-5">
      <RunAgentCard run={run} />
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        <Fact label="Tags" className="sm:col-span-2">
          <RunTags run={run} />
        </Fact>
        <Fact label="Workflow">{run.workflow ?? 'Single job'}</Fact>
        <Fact label="Pull request" className="sm:col-span-2">
          {run.pr ? (
            <div className="flex flex-wrap items-center gap-2">
              <PullRequestLink run={run} />
              <span>{run.pr.title}</span>
              <Badge tone={PR_TONE[run.pr.state]}>{run.pr.state}</Badge>
              {run.pr.review === 'awaiting_you' && <Badge tone="review">Awaiting your review</Badge>}
              {run.pr.review === 'approved' && <Badge tone="done">Approved</Badge>}
              <PullRequestChecks pr={run.pr} />
            </div>
          ) : (
            <span className="text-text-muted">Not opened yet</span>
          )}
        </Fact>
        <Fact label="Branch">
          <span className="text-style-code">
            {run.branch} <CopyButton key={run.branch} label="Copy branch name" getText={() => run.branch} iconOnly="inline" />{' '}
            <span className="text-text-muted">← {run.base}</span>
          </span>
        </Fact>
        <Fact label="Head">
          <span className="text-style-code">
            {run.head}
            {hasWorktree(run) ? (
              <>
                {' '}
                <span className={dirty ? 'text-attention-text' : 'text-text-muted'}>{dirty ? 'dirty' : 'clean'}</span>
              </>
            ) : null}
          </span>
        </Fact>
        <Fact label="Worktree" className="sm:col-span-2">
          <span className="text-style-code break-all text-text-secondary">{run.worktree}</span>{' '}
          <CopyButton key={run.worktree} label="Copy worktree path" getText={() => run.worktree} iconOnly="inline" />
          {run.worktreeRemoved ? <span className="text-style-caption"> Removed after the merge</span> : null}
        </Fact>
        <Fact label="Board task" className="sm:col-span-2">
          <BoardTaskField key={run.id} run={run} />
        </Fact>
      </dl>
      <RunProof run={run} />
      <section aria-label="Review gate">
        <h3 className="mb-2 text-style-overline">Review gate</h3>
        <RunFindings run={run} />
      </section>
      <RunStory run={run} />
      <RunArtifacts run={run} onTabChange={onTabChange} onOpenPlan={onOpenPlan} />
    </div>
  );
}
