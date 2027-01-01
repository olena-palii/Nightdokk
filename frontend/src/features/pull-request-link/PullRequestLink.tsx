import type { Run } from '@/domain/types';
import { LineChanges } from './LineChanges';
import { PullRequestChip } from './PullRequestChip';
import { pullRequestUrl } from './pullRequestUrl';

export function PullRequestLink({ run, label }: { run: Run; label?: string }) {
  if (!run.pr) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <PullRequestChip number={run.pr.number} href={pullRequestUrl(run.projectId, run.pr.number)} label={label} />
      <LineChanges run={run} />
    </span>
  );
}
