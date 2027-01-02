import { HomeView } from '@/features/home/HomeView';
import { useHomeLead } from '@/features/home/useHomeLead';
import { LeadSetupView } from '@/features/lead-setup/LeadSetupView';
import type { HomeTarget } from '@/features/home-lists/homeLists';
import { useEffect, type ReactNode } from 'react';
import { Library } from '@/features/library/Library';
import { StagesView } from '@/features/stages/StagesView';
import { BlindTestsView } from '@/features/blind-tests/BlindTestsView';
import { initialFullTab } from '@/features/agents/RunSections';
import type { DetailTab } from '@/domain/detailTabs';
import { AgentsView } from '@/features/agents/AgentsView';
import { SessionsView } from '@/features/sessions/SessionsView';
import { BoardsView } from '@/features/boards/BoardsView';
import { DesignsView } from '@/features/designs/DesignsView';
import { ExperimentsView } from '@/features/experiments/ExperimentsView';
import { FullPageReviewView } from '@/features/full-page-review/FullPageReviewView';
import { IssuesView } from '@/features/issues/IssuesView';
import { LoopLinksProvider, type LoopLinks } from '@/features/loop-links/loopLinks';
import { experimentStartingToday } from '@/domain/experiment';
import { agents } from '@/features/definition-texts/definitions';
import { NotesView } from '@/features/notes/NotesView';
import { StatisticsView } from '@/features/statistics/StatisticsView';
import { HistoryPage } from '@/features/project-history/ProjectHistory';
import { ManagerFullView } from '@/features/manager-details/ManagerDetails';
import { ManagerProfilesView } from '@/features/manager-profiles/ManagerProfilesView';
import type { SetupTab } from '@/features/agent-setup/SetupHead';
import { ManagersView } from '@/features/managers/ManagersView';
import { ProjectDocsView } from '@/features/project-docs/ProjectDocsView';
import { ProjectsView } from '@/features/projects/ProjectsView';
import { SettingsView } from '@/features/settings/SettingsView';
import { routeLabel, sessionsRoute, statisticsRoute, type PrototypeRoute } from '@/domain/route';
import { TaskPage } from '@/features/task-page/TaskPage';
import type { RunFileTarget } from '@/features/task-card/TaskCard';
import { BackRow, EmptyState, PageHeader, SPLIT_ROOM, useMediaQuery } from '@/ui';

import { useExperimentsStore } from '@/store/experiments';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';

export interface Navigation {
  navigate: (route: PrototypeRoute) => void;
  replace: (route: PrototypeRoute) => void;
  backRoute: PrototypeRoute;
  goBack: () => void;
  origin: { route: PrototypeRoute; goBack: () => void } | null;
}

interface PageNavigation extends Navigation {
  defaultTab: (runId: string) => DetailTab;
  openRunById: (runId: string) => void;
}

type RouteOfPage = { [R in PrototypeRoute as R['page']]: R };
type Page = keyof RouteOfPage;
type PageProps<P extends Page> = { route: RouteOfPage[P]; nav: PageNavigation };

function useRunListProps<R extends RouteOfPage['agents' | 'sessions']>(route: R, { navigate, backRoute, defaultTab }: PageNavigation) {
  const besideList = useMediaQuery(SPLIT_ROOM);
  return {
    selectedRunId: route.runId,
    detailTab: route.detailTab,
    onTabChange: (tab: R['tab']) => navigate({ ...route, tab, runId: null } as PrototypeRoute),
    onSelectRun: (runId: string | null, tab?: DetailTab) => {
      if (runId && !besideList) {
        navigate({ page: 'run', runId, tab: tab ?? null });
        return;
      }
      const previousTab = !route.runId && backRoute.page === route.page ? backRoute.detailTab : route.detailTab;
      navigate({ ...route, runId, detailTab: tab ?? previousTab });
    },
    onDetailTabChange: (detailTab: DetailTab) => navigate({ ...route, detailTab }),
    onOpenFullPage: (runId: string) => navigate({ page: 'run', runId, tab: defaultTab(runId) }),
  };
}

function AgentsPage({ route, nav }: PageProps<'agents'>) {
  return <AgentsView {...useRunListProps(route, nav)} tab={route.tab} onOpenSetup={() => nav.navigate(setupRoute('orchestrators'))} />;
}

function SessionsPage({ route, nav }: PageProps<'sessions'>) {
  const besideList = useMediaQuery(SPLIT_ROOM);
  return (
    <SessionsView
      {...useRunListProps(route, nav)}
      tab={route.tab}
      onCreated={(runId) => nav.navigate(besideList ? sessionsRoute('active', runId) : { page: 'run', runId, tab: null })}
    />
  );
}

function RunPage({ route, nav: { replace, backRoute, goBack, defaultTab } }: PageProps<'run'>) {
  const besideList = useMediaQuery(SPLIT_ROOM);
  const backToList = () => {
    if (!besideList && (backRoute.page === 'agents' || backRoute.page === 'sessions') && backRoute.runId)
      replace({ ...backRoute, runId: null });
    else goBack();
  };
  return (
    <FullPageReviewView
      runId={route.runId}
      tab={route.tab ?? defaultTab(route.runId)}
      onTabChange={(tab) => replace({ ...route, tab })}
      backLabel={routeLabel(backRoute)}
      onBack={backToList}
    />
  );
}

const MANAGER_PAGES: readonly Page[] = ['managers', 'manager'];
const SETUP_OPENERS: readonly Page[] = [...MANAGER_PAGES, 'agents', 'history'];

function backTo(pages: readonly Page[], origin: PageNavigation['origin']): ReactNode {
  return origin && pages.includes(origin.route.page) ? <BackRow destination={routeLabel(origin.route)} onBack={origin.goBack} /> : null;
}

function ManagersPage({ route, nav: { navigate, origin } }: PageProps<'managers'>) {
  return (
    <ManagersView
      back={backTo(['designs'], origin)}
      managerId={route.managerId}
      tab={route.tab}
      proofId={route.proofId}
      onOpen={(managerId, tab) => navigate({ page: 'managers', managerId, tab })}
      onOpenSetup={() => navigate(setupRoute('managers'))}
      onOpenFullView={(managerId, tab, proofId) => navigate({ page: 'manager', managerId, tab, proofId })}
    />
  );
}

function ManagerPage({ route, nav: { replace, backRoute, goBack } }: PageProps<'manager'>) {
  const { managers, leads, chooseManager } = useManagersStore();
  const manager = [...managers, ...leads].find(({ id }) => id === route.managerId);
  const leadId = manager?.lead ? manager.id : null;
  useEffect(() => {
    if (leadId) chooseManager(leadId);
  }, [leadId, chooseManager]);
  const besideList = useMediaQuery(SPLIT_ROOM);
  const backToList = () => {
    if (!besideList && backRoute.page === 'managers' && backRoute.managerId)
      replace({ page: 'managers', managerId: null, tab: 'overview' });
    else goBack();
  };
  if (!manager) {
    return (
      <>
        <BackRow destination={routeLabel(backRoute)} onBack={backToList} />
        <PageHeader title="Manager" />
        <EmptyState>There is no such manager.</EmptyState>
      </>
    );
  }
  return (
    <ManagerFullView
      manager={manager}
      tab={route.tab}
      proofId={route.proofId}
      onTabChange={(tab) => replace({ page: 'manager', managerId: manager.id, tab })}
      backLabel={routeLabel(backRoute)}
      onBack={backToList}
    />
  );
}

function setupRoute(tab: SetupTab): PrototypeRoute {
  return tab === 'managers' ? { page: 'manager-setup', profile: null } : { page: 'stages', stageKey: null };
}

function ManagerSetupPage({ route, nav: { navigate, origin } }: PageProps<'manager-setup'>) {
  return (
    <ManagerProfilesView
      back={backTo(SETUP_OPENERS, origin)}
      profileName={route.profile}
      onChoose={(profile) => navigate({ page: 'manager-setup', profile })}
      onTabChange={(tab) => navigate(setupRoute(tab))}
    />
  );
}

function StagesPage({ route, nav: { navigate, replace, backRoute, goBack, origin } }: PageProps<'stages'>) {
  const { addExperiment } = useExperimentsStore();
  const { selectedProjectIds } = useProjectsStore();
  return (
    <StagesView
      back={backTo(SETUP_OPENERS, origin)}
      stageKey={route.stageKey}
      version={route.stageKey === null ? undefined : route.version}
      profile={route.stageKey === null ? route.profile : undefined}
      backLabel={routeLabel(backRoute)}
      onBack={goBack}
      onSelectStage={(stageKey, version) => navigate({ page: 'stages', stageKey, version })}
      onSetupTab={(tab) => navigate(setupRoute(tab))}
      onPreview={(stageKey, version) => replace({ page: 'stages', stageKey, version })}
      onTrackExperiment={(id, name, version) => {
        addExperiment(
          experimentStartingToday({
            title: `Track ${name} ${version}`,
            category: 'workflow',
            projectIds: [...selectedProjectIds],
            agentTags: [id],
            issueTags: [],
            focusMetrics: ['avg_rounds', 'review_rejections', 'avg_tokens'],
            notes: `Tracking impact after updating ${name} stage configuration to ${version}.`,
          }),
        );
        navigate({ page: 'experiments' });
      }}
    />
  );
}

function LibraryPage({ route, nav: { navigate, replace, backRoute, goBack } }: PageProps<'library'>) {
  const { addExperiment } = useExperimentsStore();
  const { selectedProjectIds } = useProjectsStore();
  const preventionTag = route.name !== null ? route.preventionTag : undefined;
  return (
    <Library
      name={route.name}
      version={route.name === null ? undefined : route.version}
      preventionTag={preventionTag}
      backLabel={routeLabel(backRoute)}
      onBack={goBack}
      onOpenRun={(runId) => navigate({ page: 'run', runId, tab: 'effort' })}
      onOpenStatistics={() => navigate({ page: 'statistics', tab: 'definitions' })}
      onTrackExperiment={(name, version) => {
        addExperiment(
          experimentStartingToday({
            title: `Track ${name} ${version}`,
            category: Object.hasOwn(agents, name) ? 'agent' : 'skill',
            projectIds: [...selectedProjectIds],
            agentTags: [name],
            issueTags: [],
            notes: `Tracking impact after updating ${name} to ${version}.`,
          }),
        );
        navigate({ page: 'experiments' });
      }}
      onPreview={(name, version) => replace({ page: 'library', name, version, preventionTag })}
    />
  );
}

function StatisticsRoutePage({ route, nav: { navigate } }: PageProps<'statistics'>) {
  return (
    <StatisticsView
      tab={route.tab}
      reviewsPart={route.tab === 'reviews' ? route.part : 'findings'}
      onTabChange={(tab, part) => navigate(statisticsRoute(tab, part))}
    />
  );
}

function openTaskRun({ navigate, defaultTab }: PageNavigation) {
  return (runId: string, target?: RunFileTarget) => {
    navigate({ page: 'run', runId, tab: target ?? defaultTab(runId) });
  };
}

function BoardsPage({ route, nav }: PageProps<'boards'>) {
  return (
    <BoardsView
      back={backTo(MANAGER_PAGES, nav.origin)}
      boardId={route.boardId}
      taskId={route.taskId}
      onSelectBoard={(boardId) => nav.navigate({ page: 'boards', boardId })}
      onOpenRun={openTaskRun(nav)}
    />
  );
}

function BoardTaskPage({ route, nav }: PageProps<'task'>) {
  return <TaskPage taskId={route.taskId} backLabel={routeLabel(nav.backRoute)} onBack={nav.goBack} onOpenRun={openTaskRun(nav)} />;
}

function NotesPage({ route, nav: { navigate, openRunById } }: PageProps<'notes'>) {
  return <NotesView noteId={route.noteId} onSelectNote={(noteId) => navigate({ page: 'notes', noteId })} onOpenRun={openRunById} />;
}

function DesignsPage({ route, nav }: PageProps<'designs'>) {
  const { navigate, backRoute, goBack } = nav;
  return (
    <DesignsView
      designId={route.designId}
      renderStory={(design) => (
        <TaskPage
          key={`${design.id} ${JSON.stringify(route.place)}`}
          taskId={design.storyId}
          design={{ place: route.place }}
          backLabel={routeLabel(backRoute)}
          onBack={goBack}
          onOpenRun={openTaskRun(nav)}
        />
      )}
      backLabel={routeLabel(backRoute)}
      onBack={goBack}
      onOpen={(designId) => navigate({ page: 'designs', designId })}
    />
  );
}

function IssuesPage({ route, nav: { navigate, replace, openRunById, backRoute, goBack } }: PageProps<'issues'>) {
  return (
    <IssuesView
      dialog={route.dialog ?? null}
      onDialogChange={(dialog) => {
        if (dialog) navigate({ ...route, dialog });
        else replace({ ...route, dialog: undefined });
      }}
      tag={route.tag}
      onTagChange={(tag) => navigate({ ...route, tag })}
      tab={route.tab}
      onTabChange={(tab) => navigate({ page: 'issues', tab })}
      onOpenRun={openRunById}
      backLabel={routeLabel(backRoute)}
      onBack={goBack}
    />
  );
}

function BlindTestsPage({ route, nav: { navigate, backRoute, goBack } }: PageProps<'blind-tests'>) {
  return (
    <BlindTestsView
      view={route.view === 'test' ? { testId: route.testId } : route.view}
      backLabel={routeLabel(backRoute)}
      onBack={goBack}
      onNewTest={() => navigate({ page: 'blind-tests', view: 'new' })}
      onOpenTest={(testId) => navigate({ page: 'blind-tests', view: 'test', testId })}
      onOpenStages={() => navigate({ page: 'stages', stageKey: null })}
    />
  );
}

function ExperimentsPage({ route, nav: { navigate, backRoute, goBack } }: PageProps<'experiments'>) {
  return (
    <ExperimentsView
      experimentId={route.experimentId}
      onOpenExperiment={(experimentId) => navigate({ page: 'experiments', experimentId })}
      backLabel={routeLabel(backRoute)}
      onBack={goBack}
    />
  );
}

const PAGES: { [P in Page]: (props: PageProps<P>) => ReactNode } = {
  agents: AgentsPage,
  sessions: SessionsPage,
  run: RunPage,
  stages: StagesPage,
  managers: ManagersPage,
  'manager-setup': ManagerSetupPage,
  'lead-setup': LeadSetupPage,
  manager: ManagerPage,
  library: LibraryPage,
  projects: () => <ProjectsView />,
  docs: ({ route, nav }) => <ProjectDocsView address={route} onOpen={(address) => nav.navigate({ page: 'docs', ...address })} />,
  statistics: StatisticsRoutePage,
  history: ({ route, nav }) => (
    <HistoryPage
      tab={route.tab ?? 'history'}
      at={route.at}
      onTabChange={(tab) => nav.navigate({ page: 'history', tab: tab === 'rollbacks' ? tab : undefined })}
      onOpenRun={nav.openRunById}
    />
  ),
  boards: BoardsPage,
  task: BoardTaskPage,
  notes: NotesPage,
  designs: DesignsPage,
  home: HomePage,
  experiments: ExperimentsPage,
  issues: IssuesPage,
  'blind-tests': BlindTestsPage,
  settings: ({ route, nav }) => (
    <SettingsView section={route.section} onSection={(section) => nav.replace({ page: 'settings', section })} />
  ),
};

function homeRoute(target: HomeTarget): PrototypeRoute {
  switch (target.kind) {
    case 'task':
      return { page: 'task', taskId: target.taskId };
    case 'design':
    case 'report':
    case 'questions':
      return { page: 'home', detail: target };
  }
}

function LeadSetupPage({ route, nav: { origin } }: PageProps<'lead-setup'>) {
  const { lead } = useHomeLead();
  return <LeadSetupView back={backTo(['home', 'manager'], origin)} projectId={route.projectId ?? lead.projectId ?? ''} />;
}

function HomePage({ route: { detail }, nav: { navigate, replace, backRoute, goBack } }: PageProps<'home'>) {
  return (
    <HomeView
      detail={detail}
      onOpenSetup={(projectId) => navigate({ page: 'lead-setup', projectId })}
      onOpen={(target) => {
        const next = homeRoute(target);
        (detail && next.page === 'home' ? replace : navigate)(next);
      }}
      onClose={() => (backRoute.page === 'home' ? goBack() : replace({ page: 'home' }))}
    />
  );
}

function PageOf<P extends Page>({ page, route, nav }: PageProps<P> & { page: P }) {
  const Component: (props: PageProps<P>) => ReactNode = PAGES[page];
  return <Component route={route} nav={nav} />;
}

export function ActivePage({ route, ...navigation }: Navigation & { route: PrototypeRoute }) {
  const { runs } = useRunsStore();
  const defaultTab = (runId: string): DetailTab => {
    const run = runs.find((item) => item.id === runId);
    return run ? initialFullTab(run) : 'chat';
  };
  const openRunById = (runId: string) => navigation.navigate({ page: 'run', runId, tab: defaultTab(runId) });
  const { navigate } = navigation;
  const loopLinks: LoopLinks = {
    openTag: (tag) => navigate({ page: 'issues', tab: 'tags', tag }),
    openExperiment: (experimentId) => navigate({ page: 'experiments', experimentId }),
    openIssue: (issueId) => navigate({ page: 'issues', tab: 'issues', dialog: { kind: 'edit', issueId } }),
    openRun: openRunById,
  };
  return (
    <LoopLinksProvider value={loopLinks}>
      <PageOf page={route.page} route={route} nav={{ ...navigation, defaultTab, openRunById }} />
    </LoopLinksProvider>
  );
}
