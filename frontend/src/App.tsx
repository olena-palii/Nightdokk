import { useEffect } from 'react';
import { formatRunsQuery, needsYouCount, parseRunsQuery, titleWithCount, type RunsQuery } from '@/domain/orchestratorRuns';
import { BUILT_ALONE } from '@/domain/builtAlone';
import { detailTabs } from '@/domain/detailTabs';
import { formatRoute, parseRoute } from '@/domain/route';
import { AppShell } from '@/features/app-shell/AppShell';
import { usePageHistory } from '@/features/page-history/usePageHistory';
import { InboxTransfer } from '@/features/quick-capture/QuickCaptureForm';
import { ConnectedDevicesCount } from '@/features/remote-access/ConnectedDevicesCount';
import { RemoteAccessPanel } from '@/features/remote-access/RemoteAccessPanel';
import { RunDetailsPage } from '@/features/run-details/RunDetailsPage';
import { RunsListPage } from '@/features/runs-list/RunsListPage';
import { GeneralSettings } from '@/features/settings/GeneralSettings';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { UpdatePanel } from '@/features/updates/UpdatePanel';
import { useApiBackups } from '@/hooks/useApiBackups';
import { useApiDefaultTheme } from '@/hooks/useApiDefaultTheme';
import { useApiInstallation } from '@/hooks/useApiInstallation';
import { useApiRemoteAccess } from '@/hooks/useApiRemoteAccess';
import { useApiRunDetails } from '@/hooks/useApiRunDetails';
import { useApiRunIssues } from '@/hooks/useApiRunIssues';
import { useApiRuns } from '@/hooks/useApiRuns';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { provideBackups } from '@/store/backups';
import { StoreProviders } from '@/store/createSlice';
import { provideDefaultTheme } from '@/store/defaultTheme';
import { provideInstallation } from '@/store/installation';
import { provideOrchestratorRuns } from '@/store/orchestratorRuns';
import { provideRemoteAccess } from '@/store/remoteAccess';
import { provideRunDetails } from '@/store/runDetails';
import { provideRunIssues } from '@/store/runIssues';
import { provideUpdates } from '@/store/updates';
import { Button, EmptyState, Panel, type Destination, type WorkspaceNavGroup } from '@/ui';

const SETTINGS_HASH = formatRoute({ page: 'settings' });

const openSettingsSection = (section: string) => {
  window.location.hash = formatRoute({ page: 'settings', section });
};

interface PageProps {
  hash: string;
  goBack: (otherwise: string) => void;
}

function ProductSettings({ hash }: PageProps) {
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

function Home() {
  return (
    <section className="home-port">
      <Panel className="bg-transparent">
        <p className="text-style-overline text-accent">Control plane</p>
        <h1 className="text-style-title">Your watch</h1>
        <p className="text-style-body">Start a run or pick up a task that needs your review.</p>
        <Button
          variant="primary"
          onClick={() => {
            window.location.hash = AGENTS_HASH;
          }}>
          Open agents
        </Button>
      </Panel>
      {BUILT_ALONE ? null : (
        <div>
          <p className="text-style-overline text-review">Explore</p>
          <h2 className="text-style-heading">Prototype</h2>
          <p className="text-style-caption">Features move here from the prototype one at a time.</p>
          <Button onClick={() => window.location.assign('/prototype.html')}>Open the prototype</Button>
        </div>
      )}
    </section>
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

const AGENTS_HASH = formatRoute({ page: 'agents', tab: 'orchestrators', runId: null, detailTab: 'chat' });

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DETAIL_TABS: readonly (string | undefined)[] = [undefined, ...detailTabs];

type RunAddress = { kind: 'list' } | { kind: 'run'; id: string } | { kind: 'invalid' };

function runAddress(hash: string): RunAddress {
  const [, , id, tab, ...rest] = (hash.split('?')[0] ?? '').replace(/^#\/?/, '').split('/');
  if (id === undefined || id === '') return { kind: 'list' };
  return RUN_ID.test(id) && DETAIL_TABS.includes(tab) && rest.length === 0 ? { kind: 'run', id } : { kind: 'invalid' };
}

function ProductRun({ id, onBack }: { id: string; onBack: () => void }) {
  const details = useApiRunDetails(id);
  const issues = useApiRunIssues(id);
  return (
    <StoreProviders slices={[provideRunDetails(details), provideRunIssues(issues)]}>
      <RunDetailsPage onBack={onBack} notFound={<NotFound />} />
    </StoreProviders>
  );
}

function ProductAgents({ hash, goBack }: PageProps) {
  const address = runAddress(hash);
  if (address.kind === 'invalid') return <NotFound />;
  const query = parseRunsQuery(hash.split('?')[1] ?? '');
  if (address.kind === 'run') {
    return <ProductRun id={address.id} onBack={() => goBack(`${AGENTS_HASH}${formatRunsQuery(query)}`)} />;
  }
  const change = (next: RunsQuery) => {
    window.location.hash = `${AGENTS_HASH}${formatRunsQuery(next)}`;
  };
  return <RunsListPage query={query} onQueryChange={change} />;
}

function pageAt(hash: string) {
  const path = hash.split('?')[0] ?? '';
  if (path === AGENTS_HASH || path.startsWith(`${AGENTS_HASH}/`)) return 'agents';
  if (parseRoute(path).page === 'settings') return 'settings';
  return /^#?\/?$/.test(hash) ? 'home' : 'unknown';
}

function pageKind(hash: string): string {
  const page = pageAt(hash);
  const address = runAddress(hash);
  return page === 'agents' && address.kind === 'run' ? `run/${address.id}` : page;
}

const MAIN_CLASSES = {
  home: 'mx-auto w-full max-w-6xl p-4 lg:p-6',
  unknown: 'mx-auto w-full max-w-6xl p-4 lg:p-6',
  settings: 'mx-auto w-full max-w-6xl p-3 lg:p-5 mb-16',
  agents: 'mx-auto h-full w-full max-w-6xl p-3 lg:p-5',
};

function showsUpdate(hash: string) {
  const route = parseRoute(hash);
  return route.page === 'settings' && route.section === 'update';
}

const PAGES = { home: Home, settings: ProductSettings, agents: ProductAgents, unknown: NotFound };

const open = (target: string) => () => {
  window.location.hash = target;
};

function navGroups(page: ReturnType<typeof pageAt>): WorkspaceNavGroup[] {
  const link = (id: Destination, label: string, onClick: () => void, active = false) => ({ id, page: id, label, active, onClick });
  const prototypeGroup = {
    title: 'Prototype',
    items: [link('knowledge', 'Knowledge demo', () => window.location.assign('/prototype.html#/knowledge'))],
  };
  return [
    {
      title: 'System',
      items: [link('home', 'Home', open(''), page === 'home'), link('agents', 'Agents', open(AGENTS_HASH), page === 'agents')],
    },
    {
      title: 'Runs',
      items: [
        link('needs-you', 'Needs you', open(AGENTS_HASH + '?filter=needs-you')),
        link('running', 'In progress', open(AGENTS_HASH + '?filter=running')),
        link('runs', 'All runs', open(AGENTS_HASH)),
        link('finished', 'Finished', open(AGENTS_HASH + '?filter=finished')),
        link('newest', 'Newest', open(AGENTS_HASH + '?sort=newest')),
      ],
    },
    ...(BUILT_ALONE ? [] : [prototypeGroup]),
  ];
}

export function App() {
  const { pages, place, goBack } = usePageHistory(pageKind);
  const hash = place.address;
  const page = pageAt(hash);
  const runs = useApiRuns();
  const remoteAccess = useApiRemoteAccess();
  const defaultTheme = useApiDefaultTheme();
  const updates = useApiUpdates();
  const installation = useApiInstallation(showsUpdate(hash), updates.version);
  const needYou = needsYouCount(runs.runs);
  useEffect(() => {
    document.title = titleWithCount('Nightdokk', needYou);
  }, [needYou]);

  const stores = [
    provideRemoteAccess(remoteAccess),
    provideDefaultTheme(defaultTheme),
    provideUpdates(updates),
    provideInstallation(installation),
    provideOrchestratorRuns(runs),
  ];
  return (
    <StoreProviders slices={stores}>
      <AppShell
        pageKey={page}
        settingsActive={page === 'settings'}
        onSettings={open(SETTINGS_HASH)}
        inbox={BUILT_ALONE ? null : <InboxTransfer />}
        summary={
          <>
            <span>
              {runs.connection === 'live'
                ? String(runs.runs.filter((run) => run.state === 'running').length) + ' running  /  ' + String(needYou) + ' need you'
                : 'Control plane · ' + runs.connection}
            </span>
            <ConnectedDevicesCount onOpen={() => openSettingsSection('remote-access')} />
          </>
        }
        groups={navGroups(page)}
        pages={pages.map((open) => {
          const name = pageAt(open.address);
          const Page = PAGES[name];
          return { id: open.page, className: MAIN_CLASSES[name], content: <Page hash={open.address} goBack={goBack} /> };
        })}
      />
    </StoreProviders>
  );
}
