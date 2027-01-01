import type { RunPullRequest } from '@/domain/orchestratorRuns';
import { checkCounts } from '@/domain/runPullRequests';
import { Fact } from '@/features/agents/Fact';
import { PullRequestMark, pullRequestLabel } from '@/features/row-parts/PullRequestState';
import { PullRequestChip } from '@/features/pull-request-link/PullRequestChip';

export function RunPullRequestFact({ pullRequest }: { pullRequest: RunPullRequest }) {
  const { number, url, state } = pullRequest;
  if (number === null || url === null || state === null) return null;
  const counts = checkCounts(pullRequest);
  return (
    <Fact label="Pull request">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <PullRequestChip number={number} href={url} />
        <PullRequestMark state={state}>{pullRequestLabel(state)}</PullRequestMark>
        {counts && <span className="text-success-text">{counts.passed} passed</span>}
        {counts !== null && counts.failed > 0 && <span className="text-danger-text">{counts.failed} failed</span>}
        {counts !== null && counts.pending > 0 && <span className="text-text-muted">{counts.pending} pending</span>}
      </span>
    </Fact>
  );
}
