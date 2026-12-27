import type { Run } from '@/domain/types';
import { LineChanges } from './LineChanges';
import { pullRequestUrl } from './pullRequestUrl';

export function PullRequestLink({ run, label }: { run: Run; label?: string }) {
  if (!run.pr) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <a
        href={pullRequestUrl(run.projectId, run.pr.number)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        title={label}
        className="inline-flex items-center gap-1 border rounded-control border-border bg-surface-subtle px-2 py-0.5 text-style-caption font-medium whitespace-nowrap text-text-muted transition-colors hover:border-highlight-border hover:text-text">
        PR #{run.pr.number}
      </a>
      <LineChanges run={run} />
    </span>
  );
}
