import type { ReviewComments } from '@/domain/reviewComments';
import type { Reviewer } from '@/domain/reviewCost';

type Row = readonly [
  recordedAt: string, reviewer: Reviewer, pullRequest: number,
  fixed: number, notFixed: number, resolved: number, open: number,
];

const ROWS: readonly Row[] = [
  ['2026-12-25T22:03:18Z', 'helium', 54, 6, 1, 0, 0],
  ['2026-12-25T22:55:40Z', 'helium', 55, 14, 1, 1, 0],
  ['2026-12-25T22:58:02Z', 'helium', 57, 1, 0, 0, 0],
  ['2026-12-25T23:01:27Z', 'helium', 58, 0, 0, 0, 0],
  ['2026-12-25T23:31:09Z', 'helium', 59, 5, 0, 0, 1],
  ['2026-12-26T00:12:51Z', 'helium', 60, 4, 1, 0, 0],
  ['2026-12-26T09:58:33Z', 'helium', 61, 2, 0, 0, 0],
  ['2026-12-26T09:58:33Z', 'astra', 61, 3, 0, 0, 0],
  ['2026-12-26T09:02:14Z', 'helium', 62, 0, 0, 0, 0],
  ['2026-12-26T09:55:46Z', 'helium', 63, 4, 1, 0, 0],
  ['2026-12-26T09:55:46Z', 'astra', 63, 5, 0, 1, 0],
  ['2026-12-26T09:49:20Z', 'helium', 64, 5, 0, 0, 0],
  ['2026-12-26T10:11:37Z', 'helium', 65, 3, 1, 0, 0],
  ['2026-12-26T09:41:58Z', 'helium', 66, 1, 0, 0, 0],
  ['2026-12-26T10:34:05Z', 'helium', 67, 7, 1, 1, 0],
  ['2026-12-26T10:34:05Z', 'astra', 67, 8, 1, 0, 2],
  ['2026-12-26T10:20:44Z', 'helium', 68, 1, 0, 0, 0],
];

export const REVIEW_COMMENTS: readonly ReviewComments[] = ROWS.map(
  ([recordedAt, reviewer, pullRequest, fixed, notFixed, resolved, open]) => ({
    projectId: 'nightdokk', recordedAt, reviewer, pullRequest, fixed, notFixed, resolved, open,
  }),
);
