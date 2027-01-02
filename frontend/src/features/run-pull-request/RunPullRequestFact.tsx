import type { RunPullRequest } from '@/domain/orchestratorRuns';
import { approvalText, checkCounts } from '@/domain/runPullRequests';
import { Fact } from '@/features/agents/Fact';
import { PullRequestMark, pullRequestLabel } from '@/features/row-parts/PullRequestState';
import { PullRequestChip } from '@/features/pull-request-link/PullRequestChip';

function CheckCounts({ passed, failed, pending }: NonNullable<ReturnType<typeof checkCounts>>) {
  return (
    <>
      <span className="text-success-text">{passed} passed</span>
      {failed > 0 && <span className="text-danger-text">{failed} failed</span>}
      {pending > 0 && <span className="text-text-muted">{pending} pending</span>}
    </>
  );
}

export function RunPullRequestFact({ pullRequest }: { pullRequest: RunPullRequest }) {
  const { number, url, state } = pullRequest;
  if (number === null || url === null || state === null) return null;
  const counts = checkCounts(pullRequest);
  const approval = approvalText(pullRequest);
  return (
    <Fact label="Pull request">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <PullRequestChip number={number} href={url} />
        <PullRequestMark state={state}>{pullRequestLabel(state)}</PullRequestMark>
        {counts && <CheckCounts {...counts} />}
        {approval && <span className="text-text-muted">{approval}</span>}
      </span>
    </Fact>
  );
}
