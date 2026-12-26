import type { PullRequestReview, Reviewer } from '@/domain/reviewCost';
import type { ProjectArea } from '@/domain/skillExpectation';

type Row = readonly [
  finishedAt: string, reviewer: Reviewer, pullRequest: number, added: number, removed: number, files: number,
  input: number, cached: number, output: number, steps: number, seconds: number,
];

const ROWS: readonly Row[] = [
  ['2026-12-25T21:52:10Z', 'helium', 55, 870, 213, 45, 237_087, 2_791_559, 36_965, 83, 184],
  ['2026-12-25T21:52:10Z', 'helium', 54, 849, 17, 25, 199_571, 1_823_329, 24_621, 77, 138],
  ['2026-12-25T22:14:20Z', 'helium', 55, 870, 213, 45, 203_512, 1_768_000, 44_983, 58, 186],
  ['2026-12-25T22:42:21Z', 'helium', 55, 977, 218, 46, 206_152, 1_216_901, 44_283, 58, 187],
  ['2026-12-25T22:48:37Z', 'helium', 57, 15, 10, 2, 116_659, 1_666_884, 26_224, 83, 144],
  ['2026-12-25T22:51:49Z', 'helium', 58, 4, 0, 1, 50_061, 248_266, 3850, 29, 37],
  ['2026-12-25T23:15:47Z', 'helium', 59, 775, 21, 19, 151_870, 1_627_814, 19_447, 74, 95],
  ['2026-12-25T23:18:44Z', 'helium', 60, 49, 5, 2, 58_720, 368_615, 13_182, 44, 89],
  ['2026-12-25T23:43:21Z', 'helium', 60, 81, 1, 3, 51_606, 214_662, 15_061, 21, 67],
  ['2026-12-26T00:04:04Z', 'helium', 60, 81, 1, 3, 41_534, 148_889, 11_472, 20, 52],
  ['2026-12-26T08:48:49Z', 'helium', 61, 84, 6, 6, 115_755, 1_103_867, 18_480, 66, 97],
  ['2026-12-26T08:56:30Z', 'helium', 62, 1, 1, 1, 81_713, 700_067, 11_380, 33, 77],
  ['2026-12-26T09:13:05Z', 'helium', 63, 268, 20, 18, 155_352, 1_322_874, 23_537, 63, 113],
  ['2026-12-26T09:24:27Z', 'helium', 64, 162, 5, 12, 128_268, 931_789, 27_015, 69, 134],
  ['2026-12-26T09:34:34Z', 'helium', 65, 72, 41, 4, 159_887, 1_779_661, 28_841, 87, 141],
  ['2026-12-26T09:35:05Z', 'helium', 66, 8, 5, 4, 126_333, 968_261, 8080, 43, 50],
  ['2026-12-26T09:35:45Z', 'helium', 64, 199, 5, 12, 98_364, 797_758, 18_884, 56, 89],
  ['2026-12-26T09:37:10Z', 'helium', 67, 329, 15, 12, 164_484, 1_658_482, 38_871, 64, 176],
  ['2026-12-26T09:43:36Z', 'astra', 63, 268, 20, 18, 24_129, 98_376, 402, 5, 23],
  ['2026-12-26T09:43:37Z', 'astra', 61, 84, 6, 6, 15_676, 94_064, 565, 6, 24],
  ['2026-12-26T09:47:38Z', 'astra', 67, 341, 15, 12, 23_923, 120_447, 532, 6, 26],
  ['2026-12-26T09:50:14Z', 'helium', 67, 341, 15, 12, 158_202, 1_304_647, 41_532, 63, 179],
  ['2026-12-26T10:04:34Z', 'helium', 65, 75, 42, 5, 106_088, 884_248, 13_930, 50, 81],
  ['2026-12-26T10:12:58Z', 'helium', 68, 5, 1, 2, 75_169, 618_588, 17_201, 35, 104],
  ['2026-12-26T10:14:37Z', 'helium', 68, 5, 1, 2, 95_711, 895_883, 14_419, 38, 83],
  ['2026-12-26T10:26:23Z', 'astra', 67, 360, 19, 13, 39_626, 11_136, 47, 1, 8],
];

const AREAS: Partial<Record<number, readonly ProjectArea[]>> = {
  54: ['docs', 'ui'],
  55: ['docs', 'backend'],
  57: ['ui'],
  59: ['docs', 'backend', 'ui'],
  61: ['backend'],
  62: ['docs'],
  63: ['docs', 'backend', 'ui', 'data'],
  64: ['docs', 'ui'],
  65: ['ui'],
  66: ['ui'],
  67: ['docs', 'backend'],
  68: ['docs'],
};

export const PULL_REQUEST_REVIEWS: readonly PullRequestReview[] = ROWS.map(
  ([finishedAt, reviewer, pullRequest, added, removed, files, input, cached, output, steps, seconds]) => ({
    projectId: 'nightdokk', finishedAt, reviewer, pullRequest, added, removed, files, input, cached, output, steps, seconds,
    areas: AREAS[pullRequest] ?? [],
  }),
);
