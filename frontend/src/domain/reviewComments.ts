import { reviewCountBars, REVIEWERS, reviewTokens, type CostBar, type PullRequestReview, type Reviewer } from './reviewCost';

export const COMMENT_RESULTS = ['fixed', 'notFixed', 'resolved', 'open'] as const;
export type CommentResult = (typeof COMMENT_RESULTS)[number];

export interface ReviewComments extends Record<CommentResult, number> {
  projectId: string;
  pullRequest: number;
  reviewer: Reviewer;
  recordedAt: string;
}

export interface CommentRow extends ReviewComments {
  comments: number;
  tokens: number;
  tokensPerComment: number | null;
}

type PullRequestId = Pick<ReviewComments, 'projectId' | 'pullRequest'>;

const samePullRequest = (a: PullRequestId, b: PullRequestId) => a.projectId === b.projectId && a.pullRequest === b.pullRequest;
const commentCount = (entry: ReviewComments) => COMMENT_RESULTS.reduce((sum, result) => sum + entry[result], 0);
const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);

export function commentRows(entries: readonly ReviewComments[], reviews: readonly PullRequestReview[]): CommentRow[] {
  return entries
    .map((entry) => {
      const comments = commentCount(entry);
      const tokens = reviews
        .filter((review) => review.reviewer === entry.reviewer && samePullRequest(review, entry))
        .reduce((sum, review) => sum + reviewTokens(review), 0);
      return { ...entry, comments, tokens, tokensPerComment: share(tokens, comments) };
    })
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || b.pullRequest - a.pullRequest);
}

export interface CommentSummary {
  comments: number;
  tokens: number;
  fixed: number;
  answered: number;
  efficiency: number | null;
  tokensPerComment: number | null;
}

export function commentSummary(rows: readonly CommentRow[]): CommentSummary {
  const sum = (name: 'comments' | 'tokens' | CommentResult) => rows.reduce((total, row) => total + row[name], 0);
  const [comments, tokens, fixed] = [sum('comments'), sum('tokens'), sum('fixed')];
  const answered = fixed + sum('notFixed');
  return { comments, tokens, fixed, answered, efficiency: share(fixed, answered), tokensPerComment: share(tokens, comments) };
}

export function commentCountBars(entries: readonly ReviewComments[], reviews: readonly PullRequestReview[]): CostBar[] {
  return reviewCountBars(reviews).flatMap((bar) => {
    const own = entries.filter((entry) => samePullRequest(entry, bar));
    if (own.length === 0) return [];
    const parts = REVIEWERS.map((part) => ({
      part,
      value: own.filter((entry) => entry.reviewer === part).reduce((sum, entry) => sum + commentCount(entry), 0),
    })).filter(({ value }) => value > 0);
    return [{ ...bar, parts, value: parts.reduce((sum, { value }) => sum + value, 0) }];
  });
}
