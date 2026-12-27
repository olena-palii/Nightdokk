import type { MergedPullRequest } from "@/domain/pullRequestInsights";
import { TODAY } from "@/domain/today";

const DAYS = 190;
const HOUR_MS = 3_600_000;

const TITLES = [
  "Fix flaky retry in the sync worker",
  "Add empty states to the settings tabs",
  "Split the run report into sections",
  "Cache project configs between runs",
  "Show the failing check next to the PR",
  "Tighten the budget check before a new round",
  "Move onboarding copy into one file",
  "Drop the unused export helpers",
];

const PROJECTS = [
  { projectId: "nightdokk", busy: 3, firstNumber: 120, minHours: 0.5, spreadHours: 30 },
  { projectId: "grand-capital", busy: 2, firstNumber: 840, minHours: 2, spreadHours: 70 },
  { projectId: "orbit-audio", busy: 1, firstNumber: 45, minHours: 4, spreadHours: 110 },
] as const;

export function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function projectPullRequests({ projectId, busy, firstNumber, minHours, spreadHours }: (typeof PROJECTS)[number],
  seed: number): MergedPullRequest[] {
  const random = seeded(seed);
  const today = Date.parse(`${TODAY}T00:00:00Z`);
  const prs: MergedPullRequest[] = [];
  for (let back = DAYS; back >= 0; back -= 1) {
    const day = today - back * 24 * HOUR_MS;
    const weekend = [0, 6].includes(new Date(day).getUTCDay());
    const merges = Math.floor(random() * (weekend ? 1.4 : busy + 1.2));
    for (let index = 0; index < merges; index += 1) {
      const mergedAt = day + (9 + random() * 9) * HOUR_MS;
      const hours = minHours + random() ** 2 * spreadHours;
      prs.push({
        projectId,
        number: firstNumber + prs.length,
        title: TITLES[prs.length % TITLES.length] ?? "Update",
        openedAt: new Date(mergedAt - hours * HOUR_MS).toISOString(),
        mergedAt: new Date(mergedAt).toISOString(),
      });
    }
  }
  return prs;
}

export const MERGED_PULL_REQUESTS: readonly MergedPullRequest[] = PROJECTS.flatMap((project, index) =>
  projectPullRequests(project, 7 + index * 31));
