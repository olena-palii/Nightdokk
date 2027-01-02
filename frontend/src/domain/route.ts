import { detailTabs, type DetailTab } from './detailTabs';

const agentTabs = ['requests', 'ready', 'orchestrators', 'done'] as const;
const sessionTabs = ['active', 'archived'] as const;
const issueTabs = ['issues', 'tags'] as const;
export const managerTabs = ['overview', 'plan', 'log', 'proof', 'questions', 'settings'] as const;
const statisticsTabs = ['overview', 'profiles', 'definitions', 'reviews', 'compare'] as const;

export type AgentTab = (typeof agentTabs)[number];
export type SessionTab = (typeof sessionTabs)[number];
export type IssueTab = (typeof issueTabs)[number];
export type ManagerTab = (typeof managerTabs)[number];
export type StatisticsTab = (typeof statisticsTabs)[number];
const reviewsParts = ['findings', 'cost', 'comments'] as const;
export type ReviewsPart = (typeof reviewsParts)[number];
export type IssueDialogMode = { kind: 'create' } | { kind: 'edit'; issueId: string };

const DEFAULT_DETAIL_TAB: Record<AgentTab, DetailTab> = {
  requests: 'chat',
  ready: 'report',
  orchestrators: 'chat',
  done: 'report',
};

export function agentsRoute(tab: AgentTab, runId: string | null = null): Extract<PrototypeRoute, { page: 'agents' }> {
  return { page: 'agents', tab, runId, detailTab: DEFAULT_DETAIL_TAB[tab] };
}

export function sessionsRoute(tab: SessionTab, runId: string | null = null): Extract<PrototypeRoute, { page: 'sessions' }> {
  return { page: 'sessions', tab, runId, detailTab: 'chat' };
}

export type HomeDetail =
  { kind: 'report'; runId: string } | { kind: 'questions'; managerId: string } | { kind: 'design'; designId: string };

export type PrototypeRoute =
  | { page: 'home'; detail?: HomeDetail }
  | { page: 'agents'; tab: AgentTab; runId: string | null; detailTab: DetailTab }
  | { page: 'sessions'; tab: SessionTab; runId: string | null; detailTab: DetailTab }
  | { page: 'run'; runId: string; tab: DetailTab | null }
  | { page: 'stages'; stageKey: null; profile?: string }
  | { page: 'stages'; stageKey: string; version?: string }
  | { page: 'manager-setup'; profile: string | null }
  | { page: 'lead-setup'; projectId: string | null }
  | { page: 'managers'; managerId: string | null; tab: ManagerTab; proofId?: string }
  | { page: 'manager'; managerId: string; tab: ManagerTab; proofId?: string }
  | { page: 'library'; name: null }
  | { page: 'library'; name: string; version?: string; preventionTag?: string }
  | { page: 'projects' }
  | { page: 'docs'; projectId: string | null; branch: string | null; path: string | null }
  | { page: 'statistics'; tab: Exclude<StatisticsTab, 'reviews'> }
  | { page: 'statistics'; tab: 'reviews'; part: ReviewsPart }
  | { page: 'history'; tab?: 'rollbacks'; at?: string }
  | { page: 'boards'; boardId: string | null; taskId?: string }
  | { page: 'task'; taskId: string }
  | { page: 'notes'; noteId: string | null }
  | { page: 'designs'; designId: string | null; place?: { version: number; lines: readonly number[] } }
  | { page: 'experiments'; experimentId?: string }
  | { page: 'issues'; tab: IssueTab; tag?: string; dialog?: IssueDialogMode }
  | { page: 'blind-tests'; view: 'list' | 'new' }
  | { page: 'blind-tests'; view: 'test'; testId: string }
  | { page: 'settings'; section?: string };

export function statisticsRoute(tab: StatisticsTab, part: ReviewsPart = 'findings'): RouteOf<'statistics'> {
  return tab === 'reviews' ? { page: 'statistics', tab, part } : { page: 'statistics', tab };
}

function oneOf<T extends string>(options: readonly T[], value: string | undefined, fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}

const MAIN_BRANCH = 'main';

type RouteParts = readonly (string | undefined)[];

const planAware = (tab: string | undefined, section: string | undefined) => (tab === 'overview' && section === 'plan' ? 'plan' : tab);

function openedRun([runId, detailTab, section]: RouteParts, fallback: DetailTab) {
  return {
    runId: runId || null,
    detailTab: oneOf(detailTabs, planAware(detailTab, section), fallback),
  };
}

function parseSessions(tab: SessionTab, parts: RouteParts): PrototypeRoute {
  return { page: 'sessions', tab, ...openedRun(parts, 'chat') };
}

const wholeNumber = (value: string) => (/^[1-9]\d{0,8}$/.test(value) ? [Number(value)] : []);

function openedPlace(version = '', lines = '') {
  const [number] = wholeNumber(version);
  return number === undefined ? {} : { place: { version: number, lines: lines.split(',').flatMap(wholeNumber) } };
}

function openedManager([tab, proofId]: RouteParts): { tab: ManagerTab; proofId?: string } {
  const opened = oneOf(managerTabs, tab, 'overview');
  return { tab: opened, proofId: opened === 'proof' && proofId ? proofId : undefined };
}

function homeDetail(kind: string | undefined, id: string | undefined): HomeDetail | undefined {
  if (!id) return undefined;
  if (kind === 'report') return { kind, runId: id };
  if (kind === 'design') return { kind, designId: id };
  return kind === 'questions' ? { kind, managerId: id } : undefined;
}

function openedHistory(part: string | undefined, id: string | undefined): PrototypeRoute {
  if (part === 'rollbacks') return { page: 'history', tab: 'rollbacks' };
  return part === 'at' && id ? { page: 'history', at: id } : { page: 'history' };
}

function parseRuns([a, b, c, d]: RouteParts): PrototypeRoute {
  if (a === 'sessions') return parseSessions('active', [b, c, d]);
  const tab = oneOf(agentTabs, a, 'orchestrators');
  return { page: 'agents', tab, ...openedRun([b, c, d], DEFAULT_DETAIL_TAB[tab]) };
}

const routeParsers = new Map<string, (parts: RouteParts) => PrototypeRoute>([
  ['home', ([kind, id]) => ({ page: 'home', detail: homeDetail(kind, id) })],
  ['runs', parseRuns],
  ['agents', parseRuns],
  ['manager-setup', ([a]) => ({ page: 'manager-setup', profile: a || null })],
  ['lead-setup', ([a]) => ({ page: 'lead-setup', projectId: a || null })],
  ['sessions', ([a, ...rest]) => parseSessions(oneOf(sessionTabs, a, 'active'), rest)],
  [
    'run',
    ([a, b, c]) =>
      a
        ? {
            page: 'run',
            runId: a,
            tab: detailTabs.find((id) => id === planAware(b, c)) ?? null,
          }
        : { page: 'agents', tab: 'orchestrators', runId: null, detailTab: 'chat' },
  ],
  [
    'stages',
    ([a, b]) => {
      if (!a) return { page: 'stages', stageKey: null };
      if (a === 'profile') return { page: 'stages', stageKey: null, profile: b || undefined };
      return { page: 'stages', stageKey: a, version: b === 'main' ? undefined : b };
    },
  ],
  [
    'library',
    ([a, b, c]) =>
      a ? { page: 'library', name: a, version: b === 'main' ? undefined : b, preventionTag: c } : { page: 'library', name: null },
  ],
  ['managers', ([a, ...rest]) => ({ page: 'managers', managerId: a || null, ...openedManager(rest) })],
  [
    'manager',
    ([a, ...rest]) =>
      a ? { page: 'manager', managerId: a, ...openedManager(rest) } : { page: 'managers', managerId: null, tab: 'overview' },
  ],
  ['projects', () => ({ page: 'projects' })],
  [
    'docs',
    ([a, b, ...path]) => ({
      page: 'docs',
      projectId: a || null,
      branch: !b || b === MAIN_BRANCH ? null : b,
      path: path.filter(Boolean).join('/') || null,
    }),
  ],
  ['history', ([a, b]) => openedHistory(a, b)],
  [
    'statistics',
    ([a, b]) =>
      a === 'history' ? { page: 'history' } : statisticsRoute(oneOf(statisticsTabs, a, 'overview'), oneOf(reviewsParts, b, 'findings')),
  ],
  ['boards', ([a, b]) => ({ page: 'boards', boardId: a || null, taskId: b || undefined })],
  ['task', ([a]) => (a ? { page: 'task', taskId: a } : { page: 'boards', boardId: null })],
  ['notes', ([a]) => ({ page: 'notes', noteId: a || null })],
  ['knowledge', ([a]) => ({ page: 'notes', noteId: a || null })],
  ['designs', ([a, b, c]) => ({ page: 'designs', designId: a || null, ...openedPlace(b, c) })],
  ['experiments', ([a]) => ({ page: 'experiments', experimentId: a || undefined })],
  ['issues', ([a, b]) => ({ page: 'issues', tab: oneOf(issueTabs, a, 'issues'), tag: b })],
  [
    'issue',
    ([a, b]) => ({
      page: 'issues',
      tab: 'issues',
      tag: b,
      dialog: a === 'new' ? { kind: 'create' } : a ? { kind: 'edit', issueId: a } : undefined,
    }),
  ],
  [
    'blind-tests',
    ([a]) => {
      if (!a) return { page: 'blind-tests', view: 'list' };
      return a === 'new' ? { page: 'blind-tests', view: 'new' } : { page: 'blind-tests', view: 'test', testId: a };
    },
  ],
  ['settings', ([section]) => (section ? { page: 'settings', section } : { page: 'settings' })],
]);

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function currentAddress(address: string): string {
  return address.replace(/^#\/agents(?!\/sessions)(?=\/|\?|$)/, '#/runs');
}

export function parseRoute(hash: string): PrototypeRoute {
  const [head = '', ...rest] = hash.replace(/^#\/?/, '').split('/').map(decodePart);
  const parse = routeParsers.get(head);
  return parse ? parse(rest) : agentsRoute('requests');
}

type RouteOf<P extends PrototypeRoute['page']> = Extract<PrototypeRoute, { page: P }>;

function runListParts(route: RouteOf<'agents' | 'sessions'>): (string | null)[] {
  return [route.tab, route.runId, route.runId ? route.detailTab : null];
}

function detailId(detail: HomeDetail): string {
  if (detail.kind === 'report') return detail.runId;
  return detail.kind === 'questions' ? detail.managerId : detail.designId;
}

const routeFormatters: { [P in PrototypeRoute['page']]: (route: RouteOf<P>) => (string | null)[] } = {
  home: ({ detail }) => {
    if (!detail) return ['home'];
    return ['home', detail.kind, detailId(detail)];
  },
  agents: (route) => ['runs', ...runListParts(route)],
  sessions: (route) => ['sessions', ...runListParts(route)],
  run: (route) => ['run', route.runId, route.tab],
  stages: (route) => {
    if (route.stageKey !== null) return ['stages', route.stageKey, route.version ?? null];
    return route.profile ? ['stages', 'profile', route.profile] : ['stages'];
  },
  library: (route) =>
    route.name === null
      ? ['library']
      : ['library', route.name, route.version ?? (route.preventionTag ? 'main' : null), route.preventionTag ?? null],
  'manager-setup': (route) => ['manager-setup', route.profile],
  'lead-setup': (route) => ['lead-setup', route.projectId],
  managers: (route) => (route.managerId === null ? ['managers'] : ['managers', route.managerId, route.tab, route.proofId ?? null]),
  manager: (route) => ['manager', route.managerId, route.tab, route.proofId ?? null],
  projects: () => ['projects'],
  docs: ({ projectId, branch, path }) => {
    if (projectId === null) return ['docs'];
    return ['docs', projectId, branch ?? (path === null ? null : MAIN_BRANCH), path];
  },
  statistics: (route) => ['statistics', route.tab, route.tab === 'reviews' && route.part !== 'findings' ? route.part : null],
  history: ({ tab, at }) => (at ? ['history', 'at', at] : ['history', tab ?? null]),
  boards: (route) => ['boards', route.boardId, route.taskId ?? null],
  task: (route) => ['task', route.taskId],
  notes: (route) => ['notes', route.noteId],
  designs: ({ designId, place }) => ['designs', designId, ...(place ? [String(place.version), place.lines.join(',')] : [])],
  experiments: (route) => ['experiments', route.experimentId ?? null],
  issues: (route) => {
    if (!route.dialog) return ['issues', route.tab, route.tag ?? null];
    return ['issue', route.dialog.kind === 'create' ? 'new' : route.dialog.issueId, route.tag ?? null];
  },
  'blind-tests': (route) => {
    if (route.view === 'list') return ['blind-tests'];
    return ['blind-tests', route.view === 'test' ? route.testId : 'new'];
  },
  settings: (route) => ['settings', route.section ?? null],
};

function formatParts<P extends PrototypeRoute['page']>(route: RouteOf<P>): (string | null)[] {
  const format = routeFormatters[route.page];
  return format(route);
}

export function formatRoute(route: PrototypeRoute): string {
  return `#/${formatParts(route)
    .filter((part): part is string => part !== null)
    .map(encodeURIComponent)
    .join('/')}`;
}

const DEFAULT_BACK_ROUTE: PrototypeRoute = {
  page: 'agents',
  tab: 'orchestrators',
  runId: null,
  detailTab: 'chat',
};

function definitionParent(route: RouteOf<'library'>): PrototypeRoute {
  if (route.name === null) return DEFAULT_BACK_ROUTE;
  return route.preventionTag ? { page: 'issues', tab: 'tags', tag: route.preventionTag } : { page: 'library', name: null };
}

function listRoute(route: PrototypeRoute): PrototypeRoute | null {
  if (route.page === 'manager') return { ...route, page: 'managers' };
  if (route.page === 'task') return { page: 'boards', boardId: null };
  if (route.page === 'designs' && route.designId !== null) return { page: 'designs', designId: null };
  if (route.page === 'blind-tests' && route.view !== 'list') return { page: 'blind-tests', view: 'list' };
  if (route.page === 'experiments' && route.experimentId) return { page: 'experiments' };
  return route.page === 'issues' ? { page: 'issues', tab: route.tab } : null;
}

export function parentRoute(route: PrototypeRoute): PrototypeRoute {
  if (route.page === 'stages')
    return route.stageKey === null ? { page: 'statistics', tab: 'profiles' } : { page: 'stages', stageKey: null };
  if (route.page === 'lead-setup') return { page: 'home' };
  const list = listRoute(route);
  if (list) return list;
  return route.page === 'library' ? definitionParent(route) : DEFAULT_BACK_ROUTE;
}

const PAGE_LABELS: Record<Exclude<PrototypeRoute['page'], 'issues'>, string> = {
  home: 'Home',
  agents: 'Runs',
  sessions: 'Sessions',
  run: 'Run',
  stages: 'Agent setup',
  'manager-setup': 'Manager setup',
  'lead-setup': 'Lead setup',
  managers: 'Managers',
  manager: 'Manager',
  library: 'Agents & Skills',
  projects: 'Projects',
  docs: 'Project docs',
  statistics: 'Statistics',
  history: 'Project history',
  boards: 'Boards',
  task: 'Task',
  notes: 'Notes',
  designs: 'Designs',
  experiments: 'Experiments',
  'blind-tests': 'Blind test',
  settings: 'Settings',
};

export function routeLabel(route: PrototypeRoute): string {
  if (route.page !== 'issues') return PAGE_LABELS[route.page];
  if (route.tab === 'issues') return 'Issues';
  return route.tag ? 'Prevention report' : 'Prevention';
}

function openedTag(route: RouteOf<'issues'>): string | null {
  return route.tab === 'tags' ? `tags/${route.tag ?? ''}` : null;
}

function openedTest(route: RouteOf<'blind-tests'>): string {
  return route.view === 'test' ? `test/${route.testId}` : route.view;
}

function openedItem(route: PrototypeRoute): string | null | undefined {
  switch (route.page) {
    case 'run':
      return route.runId;
    case 'task':
      return route.taskId;
    case 'stages':
      return route.stageKey;
    case 'library':
      return route.name;
    case 'experiments':
      return route.experimentId;
    case 'manager':
      return route.managerId;
    case 'designs':
      return route.designId;
    case 'issues':
      return openedTag(route);
    case 'blind-tests':
      return openedTest(route);
    default:
      return null;
  }
}

export function pageKind(hash: string): string {
  const route = parseRoute(hash);
  return `${route.page}/${openedItem(route) ?? ''}`;
}
