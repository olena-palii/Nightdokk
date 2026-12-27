import { PROJECT_AREA_NAMES, type ProjectArea } from './projectAreas';
import { dayBefore } from './today';

export interface CheckWait {
  projectId: string;
  pullRequest: number;
  pushedAt: string;
  areas: readonly ProjectArea[];
  minutes: number;
}

export const LONG_WAIT_MINUTES = 10;
const MIN_PUSHES = 3;

export interface AreaWait {
  area: ProjectArea;
  pushes: number;
  minutes: number;
  change: number | null;
  tooLong: boolean;
}

export interface ProjectWaits {
  projectId: string;
  areas: AreaWait[];
}

const average = (waits: readonly CheckWait[]) => Math.round(waits.reduce((sum, wait) => sum + wait.minutes, 0) / waits.length);

function inPeriod(waits: readonly CheckWait[], days: number, periodsAgo: number): CheckWait[] {
  const after = dayBefore(days * (periodsAgo + 1));
  const last = dayBefore(days * periodsAgo);
  return waits.filter(({ pushedAt }) => {
    const day = pushedAt.slice(0, 10);
    return day > after && day <= last;
  });
}

function areaWait(area: ProjectArea, now: readonly CheckWait[], before: readonly CheckWait[]): AreaWait[] {
  const recent = now.filter((wait) => wait.areas.includes(area));
  if (recent.length === 0) return [];
  const earlier = before.filter((wait) => wait.areas.includes(area));
  const minutes = average(recent);
  const comparable = Math.min(recent.length, earlier.length) >= MIN_PUSHES;
  return [
    {
      area,
      pushes: recent.length,
      minutes,
      change: comparable ? minutes - average(earlier) : null,
      tooLong: minutes >= LONG_WAIT_MINUTES,
    },
  ];
}

export function projectWaits(waits: readonly CheckWait[], days: number): ProjectWaits[] {
  const now = inPeriod(waits, days, 0);
  const before = inPeriod(waits, days, 1);
  return [...new Set(now.map(({ projectId }) => projectId))].map((projectId) => {
    const ofProject = (wait: CheckWait) => wait.projectId === projectId;
    const areas = PROJECT_AREA_NAMES.flatMap((area) => areaWait(area, now.filter(ofProject), before.filter(ofProject)));
    return { projectId, areas: areas.sort((a, b) => b.minutes - a.minutes) };
  });
}

export interface PullRequestWait {
  key: string;
  pullRequest: number;
  pushedAt: string;
  areas: readonly ProjectArea[];
  pushes: number;
  value: number;
  longest: number;
}

export function pullRequestWaits(waits: readonly CheckWait[], projectId: string, area: ProjectArea | null): PullRequestWait[] {
  const byPullRequest = new Map<number, CheckWait[]>();
  for (const wait of waits.filter((item) => item.projectId === projectId)) {
    byPullRequest.set(wait.pullRequest, [...(byPullRequest.get(wait.pullRequest) ?? []), wait]);
  }
  return [...byPullRequest]
    .map(([pullRequest, pushes]) => ({
      key: `${projectId}-${String(pullRequest)}`,
      pullRequest,
      pushedAt: pushes.map(({ pushedAt }) => pushedAt).reduce((a, b) => (a > b ? a : b)),
      areas: PROJECT_AREA_NAMES.filter((name) => pushes.some(({ areas }) => areas.includes(name))),
      pushes: pushes.length,
      value: average(pushes),
      longest: Math.max(...pushes.map(({ minutes }) => minutes)),
    }))
    .filter(({ areas }) => area === null || areas.includes(area))
    .sort((a, b) => a.pushedAt.localeCompare(b.pushedAt));
}
