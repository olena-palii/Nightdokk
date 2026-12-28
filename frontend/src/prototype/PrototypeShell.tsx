import { BUILT_ALONE } from '@/domain/builtAlone';
import { ConnectedDevicesCount } from '@/features/remote-access/ConnectedDevicesCount';
import { LibraryProvider } from '@/features/library/Library';
import { useLayoutEffect } from 'react';
import { AgentsManagerBot } from '@/features/agents-manager/AgentsManagerBot';
import { AiLimitsBar } from '@/features/ai-limits/AiLimitsBar';
import { BoardsManagerBot } from '@/features/boards-manager/BoardsManagerBot';
import { InboxManagerBot } from '@/features/inbox-manager/InboxManagerBot';
import { KnowledgeManagerBot } from '@/features/knowledge-manager/KnowledgeManagerBot';
import { PreventionManagerBot } from '@/features/prevention-manager/PreventionManagerBot';
import { NotificationSounds } from '@/features/notification-sounds/NotificationSounds';
import { ProjectFilterBar } from '@/features/project-filter/ProjectFilterBar';
import { iconLabel, projectIcon } from '@/features/projects/ProjectIconPicker';
import { QuickCaptureForm } from '@/features/quick-capture/QuickCaptureForm';
import { AppShell } from '@/features/app-shell/AppShell';
import { MapLink } from '@/features/app-shell/MapLink';
import { DockMark, SPLIT_ROOM, useMediaQuery } from '@/ui';
import { agentsRoute, formatRoute, type PrototypeRoute } from '@/domain/route';
import { ActivePage } from './ActivePage';
import { useRoutes } from './useRoutes';
import { useStartPage } from './useStartPage';
import { useNavGroups } from './useNavGroups';
import { PrototypeStoreProvider } from './store';
import { useProjectsStore } from '@/store/projects';
import { useLimitsStore } from '@/store/limits';
import { useInboxStore } from '@/store/inbox';

export function PrototypeApp() {
  return (
    <PrototypeStoreProvider>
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

function useFocusOnPlan(route: PrototypeRoute) {
  const planRunId = showsRuns(route) && route.target === 'plan' ? route.runId : null;
  useLayoutEffect(() => {
    if (planRunId) document.querySelector<HTMLElement>('.workspace-page:last-child #run-plan')?.focus({ preventScroll: true });
  }, [planRunId]);
}

function useFullViewWithoutRoom(route: PrototypeRoute, replace: (next: PrototypeRoute) => void) {
  const besideList = useMediaQuery(SPLIT_ROOM);
  useLayoutEffect(() => {
    if (besideList || (route.page !== 'agents' && route.page !== 'sessions') || !route.runId) return;
    replace({ page: 'run', runId: route.runId, tab: route.detailTab, target: route.target });
  }, [besideList, route, replace]);
}

function mainClass(route: PrototypeRoute): string {
  if (showsRuns(route)) {
    return 'h-full w-full p-3 lg:px-6 lg:py-3';
  }
  if (route.page === 'blind-tests' && route.view === 'test') {
    return 'w-full p-3 max-sm:mb-8 sm:h-full lg:p-5';
  }
  if (route.page === 'knowledge') {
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
  const { captureToInbox } = useInboxStore();
  const { route, navigate, replace, pages } = useRoutes();
  useFocusOnPlan(route);
  useFullViewWithoutRoom(route, replace);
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
  useStartPage(route, navGroups.counts.requests, replace);

  return (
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
      footerLinks={<PrototypeLinks />}
      settingsActive={route.page === 'settings'}
      onSettings={() => navigate({ page: 'settings' })}
      inbox={<QuickCaptureForm onCapture={captureToInbox} />}
      tools={
        <>
          <ProjectFilterBar
            projects={projects}
            selectedIds={selectedProjectIds}
            onSelectProject={selectOnlyProject}
            onSelectAll={selectAllProjects}
          />

          <div className="limits">
            <AiLimitsBar limits={limits} />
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
  );
}

function PrototypeLinks() {
  if (BUILT_ALONE) return null;
  return (
    <>
      <MapLink href="/gallery.html">Component gallery</MapLink>
      <MapLink href="/">Open production</MapLink>
    </>
  );
}

function ManagerBots({ route }: { route: PrototypeRoute }) {
  return (
    <>
      {showsRuns(route) ? <AgentsManagerBot activeRunId={route.runId} /> : null}
      <NotificationSounds />
      {route.page === 'boards' ? <BoardsManagerBot activeBoardId={route.boardId} /> : null}
      {route.page === 'attention' ? <InboxManagerBot /> : null}
      {route.page === 'issues' ? <PreventionManagerBot /> : null}
      {route.page === 'knowledge' ? <KnowledgeManagerBot activeNoteId={route.noteId} /> : null}
    </>
  );
}
