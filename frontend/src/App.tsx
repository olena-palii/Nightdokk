import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { sessionAddress, sessionAt, sessionDetailTab } from '@/domain/sessionAddress';
import { agentsRoute, formatRoute, INBOX_ROUTE, parseRoute, sessionsRoute, type AgentTab, type PrototypeRoute } from '@/domain/route';
import { listedTab, shownState } from '@/domain/listedRuns';
import { waitingItems } from '@/domain/waitingItems';
import { AiLimitsBar } from '@/features/ai-limits/AiLimitsBar';
import { AppShell } from '@/features/app-shell/AppShell';
import { CapturedInboxView } from '@/features/attention/CapturedInboxView';
import { KeptCaptureForm } from '@/features/quick-capture/KeptCaptureForm';
import { ConnectionNotice } from '@/features/connection-note/ConnectionNotice';
import { MapLink } from '@/features/app-shell/MapLink';
import { NotificationsGroup } from '@/features/browser-notice/NotificationsGroup';
import { useWaitingNotice } from '@/features/browser-notice/useWaitingNotice';
import { DirectSessionsView } from '@/features/direct-sessions/DirectSessionsView';
import { OpenedSessionPage } from '@/features/direct-sessions/OpenedSessionPage';
import { OpenedRunPage } from '@/features/orchestrator-run/OpenedRunPage';
import { OrchestratorRunsView } from '@/features/orchestrator-runs/OrchestratorRunsView';
import { usePageHistory, type PageHistory } from '@/features/page-history/usePageHistory';
import { ConnectedDevicesCount } from '@/features/remote-access/ConnectedDevicesCount';
import { RemoteAccessPanel } from '@/features/remote-access/RemoteAccessPanel';
import { GeneralSettings } from '@/features/settings/GeneralSettings';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { UpdatePanel } from '@/features/updates/UpdatePanel';
import { useApiAskingSessions } from '@/hooks/useApiAskingSessions';
import { useApiBackups } from '@/hooks/useApiBackups';
import { useApiConnection } from '@/hooks/useApiConnection';
import { useApiDefaultTheme } from '@/hooks/useApiDefaultTheme';
import { useApiInbox } from '@/hooks/useApiInbox';
import { useApiInstallation } from '@/hooks/useApiInstallation';
import { useApiProviderStatus } from '@/hooks/useApiProviderStatus';
import { useApiRemoteAccess } from '@/hooks/useApiRemoteAccess';
import { useApiRunDetails } from '@/hooks/useApiRunDetails';
import { useApiRunResources } from '@/hooks/useApiRunResources';
import { useApiRuns } from '@/hooks/useApiRuns';
import { useApiSessionFiles } from '@/hooks/useApiSessionFiles';
import { useApiSessionLog } from '@/hooks/useApiSessionLog';
import { useApiSessions } from '@/hooks/useApiSessions';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { provideBackups } from '@/store/backups';
import { provideCapturedInbox } from '@/store/capturedInbox';
import { provideConnection } from '@/store/connection';
import { StoreProviders } from '@/store/createSlice';
import { provideDefaultTheme } from '@/store/defaultTheme';
import { provideInstallation } from '@/store/installation';
import { provideOrchestratorRuns, type OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { provideRemoteAccess } from '@/store/remoteAccess';
import { provideRunDetails } from '@/store/runDetails';
import { provideRunResources } from '@/store/runResources';
import { provideSessionFiles } from '@/store/sessionFiles';
import { provideSessionLog } from '@/store/sessionLog';
import { provideSessions } from '@/store/sessions';
import { provideUpdates } from '@/store/updates';
import { tabCounts } from '@/features/list-split/tabCounts';
import { EmptyState, SPLIT_ROOM, useMediaQuery, type WorkspaceNavGroup } from '@/ui';

const SETTINGS_HASH = formatRoute({ page: 'settings' });

const openSettingsSection = (section: string) => {
  window.location.hash = formatRoute({ page: 'settings', section });
};

const openAgents = (tab: AgentTab) => {
  window.location.hash = formatRoute(agentsRoute(tab));
};

function ProductSettings({ hash }: { hash: string }) {
  const route = parseRoute(hash);
  const backups = useApiBackups();
  return provideBackups(backups)(
    <SettingsPage
      section={route.page === 'settings' ? route.section : undefined}
      onSection={openSettingsSection}
      sections={[
        {
          id: 'general',
          label: 'General',
          content: (
            <GeneralSettings>
              <NotificationsGroup />
            </GeneralSettings>
          ),
        },
        { id: 'remote-access', label: 'Remote access', content: <RemoteAccessPanel /> },
        { id: 'update', label: 'Update', content: <UpdatePanel /> },
      ]}
    />,
  );
}

function NotFound() {
  return (
    <>
      <h1 className="text-style-title">Page not found</h1>
      <EmptyState className="py-0">There is no page at this address. Choose one in the navigation.</EmptyState>
    </>
  );
}

interface PageProps {
  hash: string;
  shown: boolean;
  history: PageHistory;
}

function ProductAgents({ hash, shown, history }: PageProps) {
  const besideList = useMediaQuery(SPLIT_ROOM);
  const parsed = parseRoute(hash);
  const route = parsed.page === 'agents' ? parsed : agentsRoute('requests');
  const { tab, runId, detailTab } = route;
  const details = useApiRunDetails(runId, shown);
  const resources = useApiRunResources(runId, shown);
  const go = goTo(history);
  const openBeside = (next: PrototypeRoute, id: string | null) =>
    go(id !== null && !besideList ? { page: 'run', runId: id, tab: null } : next);
  const openRun = (id: string | null) =>
    openBeside({ ...agentsRoute(tab, id), ...(runId !== null && tab !== 'requests' && { detailTab }) }, id);
  return provideRunResources(resources)(
    provideRunDetails(details)(
      <OrchestratorRunsView
        tab={tab}
        onTabChange={openAgents}
        opened={{
          runId,
          detailTab,
          open: openRun,
          showTab: (next) => go({ page: 'agents', tab, runId, detailTab: next }),
          openFullPage: () => runId !== null && go({ page: 'run', runId, tab: detailTab }),
        }}
        onStarted={(id) => openBeside(agentsRoute('orchestrators', id), id)}
      />,
    ),
  );
}

function ProductRun({ hash, shown, history }: PageProps) {
  const route = parseRoute(hash);
  const runId = route.page === 'run' ? route.runId : '';
  const details = useApiRunDetails(runId, shown);
  const resources = useApiRunResources(runId, shown);
  return provideRunResources(resources)(
    provideRunDetails(details)(
      <OpenedRunPage
        runId={runId}
        tab={(route.page === 'run' && route.tab) || 'chat'}
        onTabChange={(tab) => history.replace(formatRoute({ page: 'run', runId, tab }))}
        onBack={() => history.goBack(formatRoute(agentsRoute('orchestrators')))}
      />,
    ),
  );
}

const goTo = (history: PageHistory) => (next: PrototypeRoute) => history.navigate(formatRoute(next));

function ProductSessions({ hash, shown, history }: PageProps) {
  const besideList = useMediaQuery(SPLIT_ROOM);
  const parsed = parseRoute(hash);
  const { tab, runId: sessionId, detailTab } = parsed.page === 'sessions' ? parsed : sessionsRoute('active');
  const shownTab = sessionDetailTab(detailTab);
  const sessions = useApiSessions(shown);
  const log = useApiSessionLog(sessionId, shown);
  const go = goTo(history);
  return provideSessions(sessions)(
    provideSessionLog(log)(
      <DirectSessionsView
        tab={tab}
        onTabChange={(next) => go(sessionsRoute(next))}
        opened={{
          sessionId,
          detailTab: shownTab,
          open: (id) => (id !== null && !besideList ? history.navigate(sessionAddress(id, 'chat')) : go(sessionsRoute(tab, id))),
          showTab: (next) => go({ page: 'sessions', tab, runId: sessionId, detailTab: next }),
          openFullPage: () => sessionId !== null && history.navigate(sessionAddress(sessionId, shownTab)),
        }}
        onOpenRun={(runId) => go({ page: 'run', runId, tab: null })}
      />,
    ),
  );
}

function ProductSession({ hash, shown, history }: PageProps) {
  const { id, tab } = sessionAt(hash) ?? { id: '', tab: 'chat' };
  const sessions = useApiSessions(shown);
  const log = useApiSessionLog(id, shown);
  return provideSessions(sessions)(
    provideSessionLog(log)(
      <OpenedSessionPage
        sessionId={id}
        tab={tab}
        onTabChange={(next) => history.replace(sessionAddress(id, next))}
        onBack={() => history.goBack(formatRoute(sessionsRoute('active')))}
      />,
    ),
  );
}

const NO_ADDRESS = /^#?\/?$/;

function pageAt(hash: string) {
  if (NO_ADDRESS.test(hash) || /^#\/agents(\/|\?|$)/.test(hash)) return 'agents';
  if (sessionAt(hash)) return 'session';
  const { page } = parseRoute(hash.split('?')[0] ?? '');
  if (page === 'attention') return 'inbox';
  return page === 'settings' || page === 'run' || page === 'sessions' ? page : 'unknown';
}

function pageKindAt(hash: string) {
  const session = sessionAt(hash);
  if (session) return `session/${session.id}`;
  const route = parseRoute(hash);
  return route.page === 'run' ? `run/${route.runId}` : pageAt(hash);
}

const MAIN_CLASSES = {
  unknown: 'mx-auto w-full max-w-6xl p-4 lg:p-6',
  settings: 'mx-auto w-full max-w-6xl p-3 lg:p-5 mb-16',
  agents: 'h-full w-full p-3 lg:px-6 lg:py-3',
  run: 'h-full w-full p-3 lg:px-6 lg:py-3',
  inbox: 'mx-auto w-full max-w-6xl p-3 lg:p-5 mb-16',
  sessions: 'h-full w-full p-3 lg:px-6 lg:py-3',
  session: 'h-full w-full p-3 lg:px-6 lg:py-3',
};

function showsUpdate(hash: string) {
  const route = parseRoute(hash);
  return route.page === 'settings' && route.section === 'update';
}

function WithSessionFiles({ shown, children }: { shown: boolean; children: ReactNode }) {
  return provideSessionFiles(useApiSessionFiles(shown))(children);
}

const PAGES = {
  settings: ProductSettings,
  agents: ProductAgents,
  run: ProductRun,
  sessions: ProductSessions,
  session: ProductSession,
  inbox: CapturedInboxView,
  unknown: NotFound,
};

const open = (target: string) => () => {
  window.location.hash = target;
};

interface RunCounts {
  ready: number;
  requests: number;
  running: number;
}

function countRuns({ connection, runs }: OrchestratorRunsStore): RunCounts | null {
  if (connection !== 'live') return null;
  const countOn = tabCounts(runs, listedTab);
  return {
    ready: countOn('ready') ?? 0,
    requests: countOn('requests') ?? 0,
    running: runs.filter((run) => shownState(run) === 'running').length,
  };
}

function startTab({ requests, ready }: RunCounts, otherwise: AgentTab): AgentTab {
  if (requests > 0) return 'requests';
  return ready > 0 ? 'ready' : otherwise;
}

function RunSummary({ ready, requests, running }: RunCounts) {
  return (
    <>
      <button type="button" onClick={() => openAgents('ready')}>
        {ready} ready
      </button>
      <button type="button" onClick={() => openAgents('requests')}>
        {requests} requests
      </button>
      <button type="button" onClick={() => openAgents('orchestrators')}>
        {running} running
      </button>
    </>
  );
}

function navGroups(page: ReturnType<typeof pageAt>, counts: RunCounts | null, captured: number | undefined): WorkspaceNavGroup[] {
  const agents = {
    id: 'agents',
    page: 'agents',
    label: 'Agents',
    active: page === 'agents' || page === 'run',
    count: counts === null ? undefined : counts.requests + counts.ready,
    tone: 'attention',
    onClick: () => openAgents(counts === null ? 'requests' : startTab(counts, 'requests')),
  } as const;
  const inbox = {
    id: 'inbox',
    page: 'inbox',
    label: 'Inbox',
    active: page === 'inbox',
    count: captured,
    onClick: () => {
      window.location.hash = formatRoute(INBOX_ROUTE);
    },
  } as const;
  const sessions = {
    id: 'sessions',
    page: 'sessions',
    label: 'Sessions',
    active: page === 'sessions' || page === 'session',
    onClick: open(formatRoute(sessionsRoute('active'))),
  } as const;
  return [
    { title: 'Knowledge', items: [inbox] },
    { title: 'Agents', items: [agents, sessions] },
  ];
}

function useStartTab({ replace }: PageHistory, counts: RunCounts | null) {
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current || counts === null) return;
    decided.current = true;
    if (NO_ADDRESS.test(window.location.hash)) replace(formatRoute(agentsRoute(startTab(counts, 'orchestrators'))));
  }, [counts, replace]);
}

function useWaiting({ connection, runs }: OrchestratorRunsStore) {
  const sessions = useApiAskingSessions();
  const known = connection === 'live';
  return useMemo(() => (known && sessions ? waitingItems(runs, sessions) : null), [known, runs, sessions]);
}

export function App() {
  const history = usePageHistory(pageKindAt);
  const { pages, place } = history;
  const hash = place.address;
  const page = pageAt(hash);
  const connection = useApiConnection();
  const runs = useApiRuns();
  const providerStatus = useApiProviderStatus();
  const counts = countRuns(runs);
  useStartTab(history, counts);
  useWaitingNotice(useWaiting(runs));
  const remoteAccess = useApiRemoteAccess();
  const defaultTheme = useApiDefaultTheme();
  const inbox = useApiInbox(page === 'inbox');
  const updates = useApiUpdates();
  const installation = useApiInstallation(showsUpdate(hash), updates.version);
  const stores = [
    provideConnection(connection),
    provideOrchestratorRuns(runs),
    provideRemoteAccess(remoteAccess),
    provideDefaultTheme(defaultTheme),
    provideCapturedInbox(inbox),
    provideUpdates(updates),
    provideInstallation(installation),
  ];
  return (
    <StoreProviders slices={stores}>
      <AppShell
        pageKey={pageKindAt(hash)}
        settings={{ active: page === 'settings', onOpen: open(SETTINGS_HASH) }}
        summary={
          <>
            {counts && <RunSummary {...counts} />}
            <ConnectedDevicesCount onOpen={() => openSettingsSection('remote-access')} />
          </>
        }
        inbox={<KeptCaptureForm pictures={false} onCapture={inbox.capture} />}
        notice={<ConnectionNotice />}
        tools={
          <div className="limits">
            <AiLimitsBar {...providerStatus} missing="unknown" />
          </div>
        }
        groups={navGroups(page, counts, inbox.items?.length)}
        mapLinks={<MapLink href="/prototype.html">Open prototype</MapLink>}
        pages={pages.map((open) => {
          const name = pageAt(open.address);
          const Page = PAGES[name];
          return {
            id: open.page,
            className: MAIN_CLASSES[name],
            content: (
              <WithSessionFiles shown={open.page === place.page}>
                <Page hash={open.address} shown={open.page === place.page} history={history} />
              </WithSessionFiles>
            ),
          };
        })}
      />
    </StoreProviders>
  );
}
