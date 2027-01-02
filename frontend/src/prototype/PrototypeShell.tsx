import type { LeadProfile } from '@/domain/leadSetup';
import { useEffect } from 'react';
import { BUILT_ALONE } from '@/domain/builtAlone';
import { ConnectedDevicesCount } from '@/features/remote-access/ConnectedDevicesCount';
import { LibraryProvider } from '@/features/library/Library';
import { AgentsManagerBot } from '@/features/agents-manager/AgentsManagerBot';
import { AiLimitsBar } from '@/features/ai-limits/AiLimitsBar';
import { useBoardsStore } from '@/store/boards';
import { BoardsManagerBot } from '@/features/boards-manager/BoardsManagerBot';
import { DocsManagerBot } from '@/features/docs-manager/DocsManagerBot';
import { HomeManagerBot } from '@/features/home/HomeManagerBot';
import { GeneralManagerBot } from '@/features/general-manager/GeneralManagerBot';
import { NotesManagerBot } from '@/features/notes-manager/NotesManagerBot';
import { PreventionManagerBot } from '@/features/prevention-manager/PreventionManagerBot';
import { NotificationSounds } from '@/features/notification-sounds/NotificationSounds';
import { ProjectFilterBar } from '@/features/project-filter/ProjectFilterBar';
import { iconLabel, projectIcon } from '@/features/projects/ProjectIconPicker';
import { AppShell } from '@/features/app-shell/AppShell';
import { MapLink } from '@/features/app-shell/MapLink';
import { DockMark } from '@/ui';
import { DictationLanguageContext } from '@/ui/Dictation';
import { ROLLBACK_PROJECT } from '@/domain/rollback';
import { agentsRoute, formatRoute, type PrototypeRoute } from '@/domain/route';
import { ActivePage } from './ActivePage';
import { useRoutes } from './useRoutes';
import { useStartPage } from './useStartPage';
import { useNavGroups } from './useNavGroups';
import { PrototypeStoreProvider } from './store';
import { MANAGER_LANGUAGES, type OwnPage } from '@/domain/managers';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';
import { useLimitsStore } from '@/store/limits';

export function PrototypeApp({ leadProfiles }: { leadProfiles?: readonly LeadProfile[] }) {
  return (
    <PrototypeStoreProvider initialLeadProfiles={leadProfiles}>
      <LibraryProvider>
        <PrototypeShell />
      </LibraryProvider>
    </PrototypeStoreProvider>
  );
}

function showsRuns(route: PrototypeRoute): route is Extract<PrototypeRoute, { page: 'agents' | 'sessions' | 'run' }> {
  return route.page === 'agents' || route.page === 'sessions' || route.page === 'run';
}

function scrollResetKey(route: PrototypeRoute): string {
  const selectedRunId = route.page === 'agents' || route.page === 'sessions' ? route.runId : null;
  const libraryPath = route.page === 'library' ? formatRoute(route) : null;
  return [selectedRunId, 'tab' in route ? route.tab : null, libraryPath].join(' ');
}

function mainClass(route: PrototypeRoute): string {
  if (route.page === 'home') {
    return 'w-full p-3 lg:px-6 lg:py-4 mb-8';
  }
  if (showsRuns(route) || route.page === 'managers' || route.page === 'manager') {
    return 'h-full w-full p-3 lg:px-6 lg:py-3';
  }
  if (route.page === 'blind-tests' && route.view === 'test') {
    return 'w-full p-3 max-sm:mb-8 sm:h-full lg:p-5';
  }
  if (route.page === 'notes') {
    return 'mx-auto h-full w-full max-w-[1500px] p-3 lg:px-6 lg:py-4';
  }
  if (route.page === 'boards') {
    return 'w-full p-3 lg:p-5 mb-16';
  }
  return 'mx-auto w-full max-w-[1500px] p-3 lg:px-6 lg:py-4 mb-8';
}

function PrototypeShell() {
  const { projects, selectedProjectIds, selectOnlyProject, selectAllProjects } = useProjectsStore();
  const { limits } = useLimitsStore();
  const { language } = useManagersStore();
  const { route, navigate, replace, pages } = useRoutes();
  const activeProject = selectedProjectIds.length === 1 ? projects.find(({ id }) => id === selectedProjectIds[0]) : undefined;
  const navGroups = useNavGroups(route);
  const groups = navGroups.groups.map((group) => ({
    title: group.title,
    items: group.items.map(({ route: target, ...item }) => ({
      ...item,
      id: item.page,
      onClick: () => navigate(target),
    })),
  }));
  useStartPage(route, replace);

  return (
    <DictationLanguageContext value={MANAGER_LANGUAGES[language].speech}>
      <AppShell
        summary={
          <>
            <button type="button" onClick={() => navigate(agentsRoute('ready'))}>
              {navGroups.counts.ready} ready
            </button>
            <button type="button" onClick={() => navigate(agentsRoute('requests'))}>
              {navGroups.counts.requests} requests
            </button>
            <button type="button" onClick={() => navigate(agentsRoute('orchestrators'))}>
              {navGroups.counts.running} running
            </button>
            <ConnectedDevicesCount onOpen={() => navigate({ page: 'settings', section: 'remote-access' })} />
          </>
        }
        groups={groups}
        project={
          activeProject && {
            name: activeProject.name,
            icon: <DockMark icon={projectIcon(activeProject.icon)} label={iconLabel(activeProject.icon)} />,
          }
        }
        mapLinks={BUILT_ALONE ? undefined : <PrototypeLinks />}
        tools={
          <>
            <ProjectFilterBar
              projects={projects}
              selectedIds={selectedProjectIds}
              onSelectProject={selectOnlyProject}
              onSelectAll={selectAllProjects}
            />

            <div className="limits">
              <AiLimitsBar limits={limits} accountsHref={formatRoute({ page: 'settings', section: 'accounts' })} />
            </div>
          </>
        }
        pageKey={route.page}
        pages={pages.map((page) => ({
          id: page.id,
          className: mainClass(page.route),
          content: <ActivePage route={page.route} {...page.navigation} />,
          scrollResetKey: scrollResetKey(page.route),
        }))}
        managers={<ManagerBots route={route} />}
      />
    </DictationLanguageContext>
  );
}

function PrototypeLinks() {
  return (
    <>
      <MapLink href="/gallery.html">Component gallery</MapLink>
      <MapLink href="/">Open production</MapLink>
    </>
  );
}

type BoardRoute = Extract<PrototypeRoute, { page: 'boards' | 'task' }>;

function showsBoard(route: PrototypeRoute): route is BoardRoute {
  return route.page === 'boards' || route.page === 'task';
}

function BoardManagerBot({ route }: { route: BoardRoute }) {
  const { tickets } = useBoardsStore();
  if (route.page === 'boards') return <BoardsManagerBot activeBoardId={route.boardId} />;
  const ticket = tickets.find(({ id }) => id === route.taskId);
  return <BoardsManagerBot activeBoardId={ticket?.boardId ?? null} />;
}

function hasOwnChat(route: PrototypeRoute): boolean {
  return route.page === 'experiments' || (route.page === 'designs' && route.designId !== null);
}

function PageManagerBot({ route }: { route: PrototypeRoute }) {
  if (showsBoard(route)) return <BoardManagerBot route={route} />;
  switch (route.page) {
    case 'home':
      return <HomeManagerBot opened={route.detail} />;
    case 'agents':
    case 'sessions':
    case 'run':
      return <AgentsManagerBot activeRunId={route.runId} />;
    case 'issues':
      return <PreventionManagerBot />;
    case 'docs':
      return <DocsManagerBot address={route} />;
    case 'notes':
      return <NotesManagerBot activeNoteId={route.noteId} />;
    default:
      return hasOwnChat(route) ? null : <GeneralManagerBot />;
  }
}

function ownPage(route: PrototypeRoute): OwnPage | null {
  if (route.page === 'notes') return 'Notes';
  if (route.page === 'experiments') return 'Experiments';
  return route.page === 'issues' && route.tab === 'tags' ? 'Prevention' : null;
}

function useManagerOfPage(page: OwnPage | null) {
  const { managers, profiles, chooseManager } = useManagersStore();
  const profile = page && profiles.find(({ opensOn }) => opensOn.includes(page));
  const owner = profile && managers.find((item) => !item.archivedOn && item.profile === profile.name);
  const ownerId = owner?.id;
  useEffect(() => {
    if (page && ownerId) chooseManager(ownerId);
  }, [page, ownerId, chooseManager]);
}

function useLeadOfHistory(onHistory: boolean) {
  const { chooseManager } = useManagersStore();
  const { selectedProjectIds } = useProjectsStore();
  const only = selectedProjectIds.length === 1 ? selectedProjectIds[0] : undefined;
  const projectId = onHistory ? (only ?? ROLLBACK_PROJECT) : null;
  useEffect(() => {
    if (projectId) chooseManager(`lead-${projectId}`);
  }, [projectId, chooseManager]);
}

function ManagerBots({ route }: { route: PrototypeRoute }) {
  useManagerOfPage(ownPage(route));
  useLeadOfHistory(route.page === 'history');
  return (
    <>
      <PageManagerBot route={route} />
      <NotificationSounds />
    </>
  );
}
