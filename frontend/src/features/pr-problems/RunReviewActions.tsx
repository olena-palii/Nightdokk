import type { Run } from '@/domain/types';
import { PrReviewActions } from './PrReviewActions';
import type { ReviewDraft } from './useReviewDraft';

export function RunReviewActions({ run, review }: { run: Run; review: ReviewDraft }) {
  if (!run.pr) return null;
  return (
    <PrReviewActions
      mode="details"
      pr={run.pr}
      base={run.base}
      blocks={run.review.blocks}
      comment={review.comment}
      onCommentChange={review.setComment}
      onDecide={review.decide}
    />
  );
}
