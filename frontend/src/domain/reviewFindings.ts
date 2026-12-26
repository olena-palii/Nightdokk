import {
  changedLines,
  REVIEWERS,
  reviewTokens,
  sizeGroup,
  type ChangeSizeGroup,
  type PullRequestReview,
  type Reviewer,
} from './reviewCost';
import { PROJECT_AREA_NAMES, type ProjectArea } from './skillExpectation';

export const FEW_REVIEWS = 5;
const CLEAR_RATIO = 1.1;
const SIZES: readonly ChangeSizeGroup[] = ['small', 'medium', 'large'];

export type FindingTopic = 'model' | 'size-line' | 'size-review' | 'size-reviews' | 'area';
export type FindingGroup = Reviewer | ChangeSizeGroup | ProjectArea;

export interface FindingEntry {
  group: FindingGroup;
  value: number;
  reviews: number;
}

export interface ReviewFinding {
  topic: FindingTopic;
  ranked: readonly FindingEntry[];
  times: number;
  clear: boolean;
  few: readonly FindingGroup[];
}

type Reviews = readonly PullRequestReview[];

const tokensOf = (reviews: Reviews) => reviews.reduce((sum, review) => sum + reviewTokens(review), 0);
const linesOf = (reviews: Reviews) => reviews.reduce((sum, review) => sum + changedLines(review), 0);
const pullRequestsOf = (reviews: Reviews) => new Set(reviews.map((review) => `${review.projectId}#${String(review.pullRequest)}`)).size;

function finding<G extends FindingGroup>(
  topic: FindingTopic,
  groups: readonly G[],
  reviewsOf: (group: G) => Reviews,
  valueOf: (reviews: Reviews) => number,
): ReviewFinding[] {
  const ranked = groups
    .map((group) => ({ group, reviews: reviewsOf(group) }))
    .filter(({ reviews }) => reviews.length > 0)
    .map(({ group, reviews }) => ({ group, value: valueOf(reviews), reviews: reviews.length }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value);
  const [most, least] = [ranked[0], ranked.at(-1)];
  if (!most || !least || most === least) return [];
  const times = most.value / least.value;
  const few = [most, least].filter(({ reviews }) => reviews < FEW_REVIEWS).map(({ group }) => group);
  return [{ topic, ranked, times, clear: times >= CLEAR_RATIO, few }];
}

export function busiestReviewer(reviews: Reviews): Reviewer {
  const count = (reviewer: Reviewer) => reviews.filter((review) => review.reviewer === reviewer).length;
  return REVIEWERS.reduce((busiest, reviewer) => (count(reviewer) > count(busiest) ? reviewer : busiest));
}

export function reviewFindings(reviews: Reviews): ReviewFinding[] {
  const busiest = busiestReviewer(reviews);
  const own = reviews.filter((review) => review.reviewer === busiest);
  const ofSize = (from: Reviews) => (size: ChangeSizeGroup) => from.filter((review) => sizeGroup(changedLines(review)) === size);
  const perReview = (group: Reviews) => tokensOf(group) / group.length;
  return [
    ...finding('model', REVIEWERS, (reviewer) => reviews.filter((review) => review.reviewer === reviewer), perReview),
    ...finding('size-line', SIZES, ofSize(own), (group) => tokensOf(group) / Math.max(1, linesOf(group))),
    ...finding('size-review', SIZES, ofSize(own), perReview),
    ...finding('size-reviews', SIZES, ofSize(reviews), (group) => group.length / pullRequestsOf(group)),
    ...finding(
      'area',
      PROJECT_AREA_NAMES,
      (area) => reviews.filter((review) => review.areas.includes(area)),
      (group) => tokensOf(group) / pullRequestsOf(group),
    ),
  ];
}
