import { useBoardLists } from '@/features/board-lists/useBoardLists';
import { getBoardNotificationCounts } from '@/features/board-tabs/boardNotifications';
import { usePlanOf } from '@/features/manager-plan/usePlan';
import { useShownManagers } from '@/features/manager-plan/useShownManagers';
import { waitsForYou } from '@/domain/designs';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import { isWorkingRun } from '@/domain/format';
import { agentsRoute, sessionsRoute, type PrototypeRoute } from '@/domain/route';
import type { WorkspacePage, StatusTone } from '@/ui';

import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';
import { useDesignsStore } from '@/store/designs';
import { useBoardsStore } from '@/store/boards';
import { useChatsStore } from '@/store/chats';
import { useAttention } from '@/store/attention';

export interface NavItem {
  page: WorkspacePage;
  label: string;
  route: PrototypeRoute;
  active: boolean;
  count?: number;
  tone?: StatusTone;
  under?: WorkspacePage | null;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

interface NavCounts {
  requests: number;
  ready: number;
  waiting: number;
  managers: number;
  designs: number;
  running: number;
  boardNotifications: number;
}

function setupFamily(route: PrototypeRoute): NavGroup {
  return {
    title: 'Setup',
    items: [
      {
        page: 'stages',
        label: 'Agent setup',
        route: { page: 'stages', stageKey: null },
        active: route.page === 'stages',
        under: 'agents',
      },
      {
        page: 'manager-setup',
        label: 'Manager setup',
        route: { page: 'manager-setup', profile: null },
        active: route.page === 'manager-setup',
        under: 'managers',
      },
      { page: 'library', label: 'Agents & Skills', route: { page: 'library', name: null }, active: route.page === 'library' },
      { page: 'settings', label: 'Settings', route: { page: 'settings' }, active: route.page === 'settings', under: null },
    ],
  };
}

function families(route: PrototypeRoute, counts: NavCounts): NavGroup[] {
  return [
    {
      title: 'Notes',
      items: [
        { page: 'home', label: 'Home', route: { page: 'home' }, active: route.page === 'home' || route.page === 'lead-setup' },
        {
          page: 'designs',
          label: 'Designs',
          route: { page: 'designs', designId: null },
          active: route.page === 'designs',
          count: counts.designs,
          tone: 'attention',
        },
        { page: 'notes', label: 'Notes', route: { page: 'notes', noteId: null }, active: route.page === 'notes' },
      ],
    },
    {
      title: 'Agents',
      items: [
        {
          page: 'agents',
          label: 'Runs',
          route: agentsRoute('requests'),
          active: route.page === 'agents' || route.page === 'run',
          count: counts.waiting,
          tone: 'attention',
        },
        { page: 'sessions', label: 'Sessions', route: sessionsRoute('active'), active: route.page === 'sessions' },
        {
          page: 'managers',
          label: 'Managers',
          route: { page: 'managers', managerId: null, tab: 'overview' },
          active: route.page === 'managers' || route.page === 'manager',
          count: counts.managers,
          tone: 'attention',
        },
      ],
    },
    {
      title: 'Projects',
      items: [
        {
          page: 'boards',
          label: 'Boards',
          route: { page: 'boards', boardId: null },
          active: route.page === 'boards' || route.page === 'task',
          count: counts.boardNotifications,
          tone: 'attention',
        },
        { page: 'projects', label: 'Projects', route: { page: 'projects' }, active: route.page === 'projects' },
        {
          page: 'docs',
          label: 'Project docs',
          route: { page: 'docs', projectId: null, branch: null, path: null },
          active: route.page === 'docs',
        },
        { page: 'history', label: 'Project history', route: { page: 'history' }, active: route.page === 'history' },
      ],
    },
    {
      title: 'Statistics',
      items: [
        { page: 'statistics', label: 'Statistics', route: { page: 'statistics', tab: 'overview' }, active: route.page === 'statistics' },
        { page: 'blind-tests', label: 'Blind test', route: { page: 'blind-tests', view: 'list' }, active: route.page === 'blind-tests' },
      ],
    },
    {
      title: 'Issues',
      items: [
        {
          page: 'issues',
          label: 'Issues',
          route: { page: 'issues', tab: 'issues' },
          active: route.page === 'issues' && route.tab === 'issues',
        },
        {
          page: 'prevention',
          label: 'Prevention',
          route: { page: 'issues', tab: 'tags' },
          active: route.page === 'issues' && route.tab === 'tags',
        },
        { page: 'experiments', label: 'Experiments', route: { page: 'experiments' }, active: route.page === 'experiments' },
      ],
    },
    setupFamily(route),
  ];
}

export function useNavGroups(route: PrototypeRoute): { groups: NavGroup[]; counts: NavCounts } {
  const { isProjectVisible } = useProjectsStore();
  const { runs } = useRunsStore();
  const { designs } = useDesignsStore();
  const { tickets } = useBoardsStore();
  const finished = useDesignFinished();
  const { unreadBoardChatCounts } = useChatsStore();
  const attention = useAttention();
  const managers = useShownManagers();
  const planOf = usePlanOf();
  const { displayedBoards } = useBoardLists();
  const counts: NavCounts = {
    requests: attention.requests.length,
    ready: attention.ready.length,
    waiting: attention.waiting,
    managers: managers.filter((item) => !item.archivedOn && ['needs_you', 'failed'].includes(planOf(item).state)).length,
    designs: designs.filter((design) => waitsForYou(design, finished(design)) && isProjectVisible(design.projectId)).length,
    running: runs.filter((run) => isWorkingRun(run) && isProjectVisible(run.projectId) && run.status.state === 'running').length,
    boardNotifications: displayedBoards.reduce(
      (sum, board) =>
        sum +
        getBoardNotificationCounts({
          boardId: board.id,
          tasks: tickets,
          runs,
          unreadBoardChatCounts,
        }).total,
      0,
    ),
  };
  return {
    counts,
    groups: families(route, counts),
  };
}
