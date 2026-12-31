import { useEffect, useRef } from 'react';
import { agentsRoute, formatRoute, parseRoute, type AgentTab } from '@/domain/route';
import { listedTab, shownState } from '@/domain/listedRuns';
import { AppShell } from '@/features/app-shell/AppShell';
import { MapLink } from '@/features/app-shell/MapLink';
import { OrchestratorRunsView } from '@/features/orchestrator-runs/OrchestratorRunsView';
import { usePageHistory, type PageHistory } from '@/features/page-history/usePageHistory';
import { ConnectedDevicesCount } from '@/features/remote-access/ConnectedDevicesCount';
import { RemoteAccessPanel } from '@/features/remote-access/RemoteAccessPanel';
import { GeneralSettings } from '@/features/settings/GeneralSettings';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { UpdatePanel } from '@/features/updates/UpdatePanel';
import { useApiBackups } from '@/hooks/useApiBackups';
import { useApiDefaultTheme } from '@/hooks/useApiDefaultTheme';
import { useApiInstallation } from '@/hooks/useApiInstallation';
import { useApiRemoteAccess } from '@/hooks/useApiRemoteAccess';
import { useApiRuns } from '@/hooks/useApiRuns';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { provideBackups } from '@/store/backups';
import { StoreProviders } from '@/store/createSlice';
import { provideDefaultTheme } from '@/store/defaultTheme';
import { provideInstallation } from '@/store/installation';
import { provideOrchestratorRuns, type OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { provideRemoteAccess } from '@/store/remoteAccess';
import { provideUpdates } from '@/store/updates';
import { EmptyState, type WorkspaceNavGroup } from '@/ui';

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
        { id: 'general', label: 'General', content: <GeneralSettings /> },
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

function ProductAgents({ hash }: { hash: string }) {
  const route = parseRoute(hash);
  const tab = route.page === 'agents' && route.tab !== 'ready' ? route.tab : 'requests';
  return <OrchestratorRunsView tab={tab} onTabChange={openAgents} />;
}

const NO_ADDRESS = /^#?\/?$/;

function pageAt(hash: string) {
  if (NO_ADDRESS.test(hash) || /^#\/agents(\/|\?|$)/.test(hash)) return 'agents';
  return parseRoute(hash.split('?')[0] ?? '').page === 'settings' ? 'settings' : 'unknown';
}

const MAIN_CLASSES = {
  unknown: 'mx-auto w-full max-w-6xl p-4 lg:p-6',
  settings: 'mx-auto w-full max-w-6xl p-3 lg:p-5 mb-16',
  agents: 'h-full w-full p-3 lg:px-6 lg:py-3',
};

function showsUpdate(hash: string) {
  const route = parseRoute(hash);
  return route.page === 'settings' && route.section === 'update';
}

const PAGES = { settings: ProductSettings, agents: ProductAgents, unknown: NotFound };

const open = (target: string) => () => {
  window.location.hash = target;
};

interface RunCounts {
  requests: number;
  running: number;
}

function countRuns({ connection, runs }: OrchestratorRunsStore): RunCounts | null {
  if (connection !== 'live') return null;
  return {
    requests: runs.filter((run) => listedTab(run) === 'requests').length,
    running: runs.filter((run) => shownState(run) === 'running').length,
  };
}

function RunSummary({ requests, running }: RunCounts) {
  return (
    <>
      <button type="button" onClick={() => openAgents('requests')}>
        {requests} requests
      </button>
      <button type="button" onClick={() => openAgents('orchestrators')}>
        {running} running
      </button>
    </>
  );
}

function navGroups(page: ReturnType<typeof pageAt>, counts: RunCounts | null): WorkspaceNavGroup[] {
  const agents = {
    id: 'agents',
    page: 'agents',
    label: 'Agents',
    active: page === 'agents',
    count: counts?.requests,
    tone: 'attention',
    onClick: () => openAgents('requests'),
  } as const;
  return [{ title: 'Agents', items: [agents] }];
}

function useStartTab({ replace }: PageHistory, counts: RunCounts | null) {
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current || counts === null) return;
    decided.current = true;
    if (NO_ADDRESS.test(window.location.hash)) replace(formatRoute(agentsRoute(counts.requests > 0 ? 'requests' : 'orchestrators')));
  }, [counts, replace]);
}

export function App() {
  const history = usePageHistory(pageAt);
  const { pages, place } = history;
  const hash = place.address;
  const page = pageAt(hash);
  const runs = useApiRuns();
  const counts = countRuns(runs);
  useStartTab(history, counts);
  const remoteAccess = useApiRemoteAccess();
  const defaultTheme = useApiDefaultTheme();
  const updates = useApiUpdates();
  const installation = useApiInstallation(showsUpdate(hash), updates.version);
  const stores = [
    provideOrchestratorRuns(runs),
    provideRemoteAccess(remoteAccess),
    provideDefaultTheme(defaultTheme),
    provideUpdates(updates),
    provideInstallation(installation),
  ];
  return (
    <StoreProviders slices={stores}>
      <AppShell
        pageKey={page}
        settings={{ active: page === 'settings', onOpen: open(SETTINGS_HASH) }}
        summary={
          <>
            {counts && <RunSummary {...counts} />}
            <ConnectedDevicesCount onOpen={() => openSettingsSection('remote-access')} />
          </>
        }
        groups={navGroups(page, counts)}
        mapLinks={<MapLink href="/prototype.html">Open prototype</MapLink>}
        pages={pages.map((open) => {
          const name = pageAt(open.address);
          const Page = PAGES[name];
          return { id: open.page, className: MAIN_CLASSES[name], content: <Page hash={open.address} /> };
        })}
      />
    </StoreProviders>
  );
}
