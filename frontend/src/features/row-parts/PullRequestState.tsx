import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, type LucideIcon } from 'lucide-react';
import type { PullRequestSummary } from '@/domain/types';
import { cx } from '@/ui';

type PullRequestState = PullRequestSummary['state'];

const LOOKS: Record<PullRequestState, { label: string; Icon: LucideIcon; tone: string }> = {
  open: { label: 'Open', Icon: GitPullRequest, tone: 'text-success-text' },
  draft: { label: 'Draft', Icon: GitPullRequestDraft, tone: 'text-text-muted' },
  merged: { label: 'Merged', Icon: GitMerge, tone: 'text-review-text' },
  closed: { label: 'Closed', Icon: GitPullRequestClosed, tone: 'text-danger-text' },
};

export const pullRequestLabel = (state: PullRequestState) => LOOKS[state].label;

export function PullRequestMark({ state, children }: { state: PullRequestState; children: string }) {
  const { Icon, tone } = LOOKS[state];
  return (
    <span className={cx('inline-flex items-center gap-1', tone)}>
      <Icon size={14} strokeWidth={1.5} aria-hidden />
      <span className="group-hover/link:underline">{children}</span>
    </span>
  );
}
