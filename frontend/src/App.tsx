import { BUILT_ALONE } from '@/domain/builtAlone';
import { formatRoute, parseRoute } from '@/domain/route';
import { AppShell } from '@/features/app-shell/AppShell';
import { MapLink } from '@/features/app-shell/MapLink';
import { usePageHistory } from '@/features/page-history/usePageHistory';
import { ConnectedDevicesCount } from '@/features/remote-access/ConnectedDevicesCount';
import { RemoteAccessPanel } from '@/features/remote-access/RemoteAccessPanel';
import { GeneralSettings } from '@/features/settings/GeneralSettings';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { UpdatePanel } from '@/features/updates/UpdatePanel';
import { useApiBackups } from '@/hooks/useApiBackups';
import { useApiDefaultTheme } from '@/hooks/useApiDefaultTheme';
import { useApiInstallation } from '@/hooks/useApiInstallation';
import { useApiRemoteAccess } from '@/hooks/useApiRemoteAccess';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { provideBackups } from '@/store/backups';
import { StoreProviders } from '@/store/createSlice';
import { provideDefaultTheme } from '@/store/defaultTheme';
import { provideInstallation } from '@/store/installation';
import { provideRemoteAccess } from '@/store/remoteAccess';
import { provideUpdates } from '@/store/updates';
import { EmptyState, PageHeader, type WorkspaceNavGroup } from '@/ui';

const SETTINGS_HASH = formatRoute({ page: 'settings' });

const openSettingsSection = (section: string) => {
  window.location.hash = formatRoute({ page: 'settings', section });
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

function ProductAgents() {
  return (
    <>
      <PageHeader title="Agents" />
      <EmptyState>This page is not implemented yet.</EmptyState>
    </>
  );
}

function pageAt(hash: string) {
  if (/^#?\/?$/.test(hash) || /^#\/agents(\/|\?|$)/.test(hash)) return 'agents';
  return parseRoute(hash.split('?')[0] ?? '').page === 'settings' ? 'settings' : 'unknown';
}

const MAIN_CLASSES = {
  unknown: 'mx-auto w-full max-w-6xl p-4 lg:p-6',
  settings: 'mx-auto w-full max-w-6xl p-3 lg:p-5 mb-16',
  agents: 'mx-auto h-full w-full max-w-6xl p-3 lg:p-5',
};

function showsUpdate(hash: string) {
  const route = parseRoute(hash);
  return route.page === 'settings' && route.section === 'update';
}

const PAGES = { settings: ProductSettings, agents: ProductAgents, unknown: NotFound };

const open = (target: string) => () => {
  window.location.hash = target;
};

function navGroups(page: ReturnType<typeof pageAt>): WorkspaceNavGroup[] {
  const agents = { id: 'agents', page: 'agents', label: 'Agents', active: page === 'agents', onClick: open('#/agents') } as const;
  return [{ title: 'System', items: [agents] }];
}

export function App() {
  const { pages, place } = usePageHistory(pageAt);
  const hash = place.address;
  const page = pageAt(hash);
  const remoteAccess = useApiRemoteAccess();
  const defaultTheme = useApiDefaultTheme();
  const updates = useApiUpdates();
  const installation = useApiInstallation(showsUpdate(hash), updates.version);
  const stores = [
    provideRemoteAccess(remoteAccess),
    provideDefaultTheme(defaultTheme),
    provideUpdates(updates),
    provideInstallation(installation),
  ];
  return (
    <StoreProviders slices={stores}>
      <AppShell
        pageKey={page}
        settingsActive={page === 'settings'}
        onSettings={open(SETTINGS_HASH)}
        summary={<ConnectedDevicesCount onOpen={() => openSettingsSection('remote-access')} />}
        groups={navGroups(page)}
        footerLinks={BUILT_ALONE ? null : <MapLink href="/prototype.html">Open prototype</MapLink>}
        pages={pages.map((open) => {
          const name = pageAt(open.address);
          const Page = PAGES[name];
          return { id: open.page, className: MAIN_CLASSES[name], content: <Page hash={open.address} /> };
        })}
      />
    </StoreProviders>
  );
}
