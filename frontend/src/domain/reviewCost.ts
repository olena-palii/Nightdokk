import type { ProjectArea } from './projectAreas';
import { dayBefore } from './today';

export type Reviewer = 'helium' | 'astra';
export const REVIEWERS: readonly Reviewer[] = ['helium', 'astra'];

export interface PullRequestReview {
  projectId: string;
  finishedAt: string;
  reviewer: Reviewer;
  pullRequest: number;
  added: number;
  removed: number;
  files: number;
  input: number;
  cached: number;
  output: number;
  steps: number;
  seconds: number;
  areas: readonly ProjectArea[];
}

export const reviewTokens = (review: Pick<PullRequestReview, 'input' | 'cached' | 'output'>) =>
  review.input + review.cached + review.output;
export const changedLines = (review: PullRequestReview) => review.added + review.removed;

export interface ReviewerCost {
  reviewer: Reviewer;
  reviews: number;
  lines: number;
  input: number;
  cached: number;
  output: number;
  tokens: number;
  steps: number;
  seconds: number;
}

export function reviewerCosts(reviews: readonly PullRequestReview[], { perLine }: { perLine: boolean }): ReviewerCost[] {
  return REVIEWERS.flatMap((reviewer) => {
    const own = reviews.filter((review) => review.reviewer === reviewer);
    if (own.length === 0) return [];
    const sum = (value: (review: PullRequestReview) => number) => own.reduce((total, review) => total + value(review), 0);
    const units = perLine ? Math.max(1, sum(changedLines)) : own.length;
    return [
      {
        reviewer,
        reviews: own.length,
        lines: sum(changedLines),
        input: sum((review) => review.input) / units,
        cached: sum((review) => review.cached) / units,
        output: sum((review) => review.output) / units,
        tokens: sum(reviewTokens) / units,
        steps: sum((review) => review.steps) / units,
        seconds: sum((review) => review.seconds) / units,
      },
    ];
  });
}

export const RECENT_DAYS = 30;

export function recentReviews(reviews: readonly PullRequestReview[], today: string): PullRequestReview[] {
  const since = dayBefore(RECENT_DAYS, today);
  return reviews.filter((review) => review.finishedAt >= since);
}

export type ReviewScope = 'all' | 'first' | 'repeat' | 'pull-request';
export type CostPart = 'input' | 'cached' | 'output' | 'steps' | Reviewer;

const MEASURES = { tokens: ['input', 'cached', 'output'], steps: ['steps'] } as const;
export type ReviewMeasure = keyof typeof MEASURES;

export type ReviewUse = Pick<PullRequestReview, 'input' | 'cached' | 'output' | 'steps' | 'seconds'>;

export interface CostBar {
  key: string;
  projectId: string;
  pullRequest: number;
  finishedAt: string;
  added: number;
  removed: number;
  files: number;
  areas: readonly ProjectArea[];
  reviews: number;
  reviewers: readonly Reviewer[];
  parts: readonly { part: CostPart; value: number }[];
  value: number;
  used: ReviewUse;
}

function groupReviews(reviews: readonly PullRequestReview[], scope: ReviewScope): PullRequestReview[][] {
  const ordered = [...reviews].sort((a, b) => a.finishedAt.localeCompare(b.finishedAt));
  const byPullRequest = new Map<string, PullRequestReview[]>();
  for (const review of ordered) {
    const key = `${review.projectId}#${String(review.pullRequest)}`;
    byPullRequest.set(key, [...(byPullRequest.get(key) ?? []), review]);
  }
  if (scope === 'pull-request') {
    const finished = (group: PullRequestReview[]) => group.at(-1)?.finishedAt ?? '';
    return [...byPullRequest.values()].sort((a, b) => finished(a).localeCompare(finished(b)));
  }
  const first = new Set([...byPullRequest.values()].map(([review]) => review));
  return ordered.filter((review) => scope === 'all' || first.has(review) === (scope === 'first')).map((review) => [review]);
}

function barOf(group: readonly PullRequestReview[], latest: PullRequestReview, parts: CostBar['parts'], units = 1): CostBar {
  const used = (name: keyof ReviewUse) => group.reduce((sum, review) => sum + review[name], 0) / units;
  return {
    key: `${latest.projectId}-${String(latest.pullRequest)}-${latest.finishedAt}-${latest.reviewer}`,
    projectId: latest.projectId,
    pullRequest: latest.pullRequest,
    finishedAt: latest.finishedAt,
    added: latest.added,
    removed: latest.removed,
    files: latest.files,
    areas: latest.areas,
    reviews: group.length,
    reviewers: REVIEWERS.filter((reviewer) => group.some((review) => review.reviewer === reviewer)),
    parts,
    value: parts.reduce((sum, part) => sum + part.value, 0),
    used: { input: used('input'), cached: used('cached'), output: used('output'), steps: used('steps'), seconds: used('seconds') },
  };
}

export function reviewCountBars(reviews: readonly PullRequestReview[]): CostBar[] {
  return groupReviews(reviews, 'pull-request').flatMap((group) => {
    const latest = group.at(-1);
    if (!latest) return [];
    const counts = REVIEWERS.map((part) => ({ part, value: group.filter((review) => review.reviewer === part).length }));
    return [
      barOf(
        group,
        latest,
        counts.filter(({ value }) => value > 0),
      ),
    ];
  });
}

export function costBars(
  reviews: readonly PullRequestReview[],
  { scope, measure, perLine }: { scope: ReviewScope; measure: ReviewMeasure; perLine: boolean },
): CostBar[] {
  return groupReviews(reviews, scope).flatMap((group) => {
    const latest = group.at(-1);
    if (!latest) return [];
    const lines = changedLines(latest);
    if (perLine && lines === 0) return [];
    const parts = MEASURES[measure].map((part) => ({
      part,
      value: group.reduce((sum, review) => sum + review[part], 0) / (perLine ? lines : 1),
    }));
    return [barOf(group, latest, parts, perLine ? lines : 1)];
  });
}

export const LATEST_BARS = 100;

export const latestBars = <T>(bars: readonly T[]): readonly T[] => bars.slice(-LATEST_BARS);

export type ChangeSizeGroup = 'small' | 'medium' | 'large';

export function sizeGroup(lines: number): ChangeSizeGroup {
  if (lines < 100) return 'small';
  return lines <= 1000 ? 'medium' : 'large';
}

export function costsBySize(
  reviews: readonly PullRequestReview[],
  options: { perLine: boolean },
): { size: ChangeSizeGroup; costs: ReviewerCost[] }[] {
  return (['small', 'medium', 'large'] as const).map((size) => ({
    size,
    costs: reviewerCosts(
      reviews.filter((review) => sizeGroup(changedLines(review)) === size),
      options,
    ),
  }));
}

const OUTLIER_RATIO = 3;

export function usualPeak(values: readonly number[]): number {
  const sorted = values.filter((value) => value > 0).sort((a, b) => a - b);
  const upperQuarter = sorted[Math.floor((sorted.length - 1) * 0.75)] ?? 1;
  return sorted.filter((value) => value <= upperQuarter * OUTLIER_RATIO).at(-1) ?? 1;
}

const ROUND_STEPS = [1, 2, 2.5, 5, 10];

export function axisTicks(peak: number, { whole = false } = {}): number[] {
  const rough = whole ? Math.max(1, peak / 4) : peak / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = (ROUND_STEPS.find((round) => round * power >= rough && (!whole || Number.isInteger(round * power))) ?? 10) * power;
  return Array.from({ length: Math.ceil(peak / step - 1e-9) + 1 }, (_, index) => index * step);
}
