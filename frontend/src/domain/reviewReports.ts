import { runDay } from './runDays';
import type { ReviewFinding, Run } from './types';

export function lineChanges(run: Pick<Run, 'files'>): { added: number; removed: number } {
  return run.files.reduce((sum, file) => ({ added: sum.added + file.added, removed: sum.removed + file.removed }), {
    added: 0,
    removed: 0,
  });
}

export interface ChangeSize {
  runId: string;
  title: string;
  day: string;
  added: number;
  removed: number;
  issues: number;
}

export function changeSizes(runs: readonly Run[]): ChangeSize[] {
  return runs
    .filter((run) => run.pr !== null && run.files.length > 0)
    .sort((a, b) => b.updatedMinAgo - a.updatedMinAgo || a.id.localeCompare(b.id))
    .map((run) => ({ runId: run.id, title: run.title, day: runDay(run), ...lineChanges(run), issues: run.findings.length }));
}

const agentIssues = (run: Run): ReviewFinding[] => run.findings.filter((issue) => issue.foundBy !== null);

export interface ProfileIssues {
  profile: string;
  logged: number;
  useful: number;
  notUseful: number;
  undecided: number;
  usefulShare: number | null;
}

export function issuesByProfile(runs: readonly Run[]): ProfileIssues[] {
  const byProfile = new Map<string, ReviewFinding[]>();
  for (const run of runs) byProfile.set(run.profile, [...(byProfile.get(run.profile) ?? []), ...agentIssues(run)]);
  return [...byProfile]
    .map(([profile, issues]) => {
      const useful = issues.filter((issue) => issue.status === 'fixed').length;
      const notUseful = issues.filter((issue) => issue.status === 'dismissed').length;
      return {
        profile,
        logged: issues.length,
        useful,
        notUseful,
        undecided: issues.length - useful - notUseful,
        usefulShare: useful + notUseful > 0 ? useful / (useful + notUseful) : null,
      };
    })
    .sort((a, b) => b.useful - a.useful || (b.usefulShare ?? -1) - (a.usefulShare ?? -1) || a.profile.localeCompare(b.profile));
}

export const TOP_TAGS = 10;

export interface IssueHeat {
  profiles: readonly string[];
  tags: readonly string[];
  allTags: number;
  cells: ReadonlyMap<string, number>;
  profileTotals: ReadonlyMap<string, number>;
  tagTotals: ReadonlyMap<string, number>;
  total: number;
  peak: number;
}

export const heatKey = (profile: string, tag: string) => `${profile}\u0000${tag}`;

const add = (map: Map<string, number>, key: string, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
const byCount = (totals: Map<string, number>) => [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([key]) => key);

export function issueHeat(runs: readonly Run[]): IssueHeat {
  const tagged = runs.flatMap((run) => agentIssues(run).flatMap(({ tags }) => tags.map((tag) => ({ profile: run.profile, tag }))));
  const tagTotals = new Map<string, number>();
  for (const { tag } of tagged) add(tagTotals, tag);
  const ranked = byCount(tagTotals);
  const tags = ranked.slice(0, TOP_TAGS);
  const cells = new Map<string, number>();
  const profileTotals = new Map<string, number>();
  for (const { profile, tag } of tagged) {
    const shown = tags.includes(tag);
    add(profileTotals, profile, shown ? 1 : 0);
    if (shown) add(cells, heatKey(profile, tag));
  }
  return {
    profiles: byCount(profileTotals),
    tags,
    allTags: ranked.length,
    cells,
    profileTotals,
    tagTotals,
    total: [...cells.values()].reduce((sum, value) => sum + value, 0),
    peak: Math.max(0, ...cells.values()),
  };
}

export interface SizeVsIssues {
  medianLines: number;
  larger: { runs: number; issuesPerRun: number };
  smaller: { runs: number; issuesPerRun: number };
}

export function sizeVsIssues(sizes: readonly ChangeSize[]): SizeVsIssues | null {
  if (sizes.length < 2) return null;
  const lines = (size: ChangeSize) => size.added + size.removed;
  const sorted = [...sizes].sort((a, b) => lines(a) - lines(b));
  const middle = Math.floor(sorted.length / 2);
  const pivot = sorted[middle];
  if (!pivot) return null;
  const medianLines = lines(pivot);
  const group = (part: readonly ChangeSize[]) => ({
    runs: part.length,
    issuesPerRun: part.length > 0 ? part.reduce((sum, size) => sum + size.issues, 0) / part.length : 0,
  });
  return { medianLines, smaller: group(sorted.slice(0, middle)), larger: group(sorted.slice(middle)) };
}
