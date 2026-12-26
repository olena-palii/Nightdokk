import { BUILT_ALONE } from '@/domain/builtAlone';
import { ConnectedDevicesCount } from '@/features/remote-access/ConnectedDevicesCount';
import { LibraryProvider } from '@/features/library/Library';
import { useLayoutEffect, useRef } from 'react';
import { AgentsManagerBot } from '@/features/agents-manager/AgentsManagerBot';
import { AiLimitsBar } from '@/features/ai-limits/AiLimitsBar';
import { BoardsManagerBot } from '@/features/boards-manager/BoardsManagerBot';
import { InboxManagerBot } from '@/features/inbox-manager/InboxManagerBot';
import { KnowledgeManagerBot } from '@/features/knowledge-manager/KnowledgeManagerBot';
import { PreventionManagerBot } from '@/features/prevention-manager/PreventionManagerBot';
import { NotificationSounds } from '@/features/notification-sounds/NotificationSounds';
import { ProjectFilterBar } from '@/features/project-filter/ProjectFilterBar';
import { iconLabel, projectIcon } from '@/features/projects/ProjectIconPicker';
import { QuickCaptureForm, useInboxTransfer } from '@/features/quick-capture/QuickCaptureForm';
import { AgentCharacterProvider } from '@/features/run-agent/AgentCharacter';
import { AppShell } from '@/features/app-shell/AppShell';
import { DockMark, cx, focusRing } from '@/ui';
import { agentsRoute, formatRoute, type PrototypeRoute } from '@/domain/route';
import { ActivePage } from './ActivePage';
import { useHashRoute } from './useHashRoute';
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
        <AgentCharacterProvider>
          <PrototypeShell />
        </AgentCharacterProvider>
      </LibraryProvider>
    </PrototypeStoreProvider>
  );
}

function showsRuns(route: PrototypeRoute): route is Extract<PrototypeRoute, { page: 'agents' | 'sessions' | 'run' }> {
  return route.page === 'agents' || route.page === 'sessions' || route.page === 'run';
}

function useScrollReset(route: PrototypeRoute) {
  const scrollArea = useRef<HTMLDivElement>(null);
  const libraryPath = route.page === 'library' ? formatRoute(route) : null;
  const selectedRunId = route.page === 'agents' || route.page === 'sessions' ? route.runId : null;
  const stage = route.page === 'stages' ? (route.stageKey ?? 'list') : null;
  const tab = 'tab' in route ? route.tab : null;
  const planRunId = showsRuns(route) && route.target === 'plan' ? route.runId : null;
  useLayoutEffect(() => {
    const area = scrollArea.current;
    if (!area) return;
    if (selectedRunId || libraryPath || stage || tab) area.scrollTop = 0;
    if (!planRunId) return;
    area.querySelector<HTMLElement>('#run-plan')?.focus({ preventScroll: true });
  }, [selectedRunId, planRunId, libraryPath, stage, tab]);
  return scrollArea;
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
  useInboxTransfer(captureToInbox);
  const { route, navigate, replace, backRoute, goBack } = useHashRoute();
  const scrollArea = useScrollReset(route);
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
      scrollRef={scrollArea}
      mainClassName={mainClass(route)}
      managers={<ManagerBots route={route} />}>
      <ActivePage route={route} navigate={navigate} replace={replace} backRoute={backRoute} goBack={goBack} />
    </AppShell>
  );
}

function PrototypeLinks() {
  if (BUILT_ALONE) return null;
  return (
    <>
      <a
        href="/gallery.html"
        className={cx(
          'px-2 py-1.5 rounded-control text-left text-style-label text-text-secondary hover:bg-hover hover:text-heading',
          focusRing,
        )}>
        Component gallery
      </a>
      <a
        href="/"
        className={cx(
          'px-2 py-1.5 rounded-control text-left text-style-label text-text-muted hover:bg-hover hover:text-heading',
          focusRing,
        )}>
        Exit prototype
      </a>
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
