import { useMemo, useState, type ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Glyph, ManagerDockContext, type ManagerDock, type WorkspaceNavGroup } from '@/ui';
import { DefaultDesign } from '@/features/appearance/DefaultDesign';
import { ThemeButton } from '@/features/appearance/ThemeButton';
import { Compass } from './Compass';
import { SideNav } from './SideNav';
import { FocusToggle } from '@/features/focus-mode/FocusToggle';
import { ShellPage, type ShellPageContent } from './ShellPage';
import { useMenuWidth } from './menuWidth';
import { ReadingModeProvider, useReadingModeState } from '@/features/focus-mode/readingMode';

interface AppShellProps {
  groups: readonly WorkspaceNavGroup[];
  summary: ReactNode;
  project?: { name: string; icon: ReactNode };
  mapLinks?: ReactNode;
  settings?: { active: boolean; onOpen: () => void };
  inbox?: ReactNode;
  notice?: ReactNode;
  tools?: ReactNode;
  pageKey: string;
  pages: readonly ShellPageContent[];
  managers?: ReactNode;
}

function MenuToggle({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const label = collapsed ? 'Expand the menu' : 'Collapse the menu to icons';
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button type="button" className="menu-toggle touch-target" aria-label={label} title={label} onClick={onToggle}>
      <Icon size={20} aria-hidden />
    </button>
  );
}

export function AppShell({ groups, project, mapLinks, notice, tools, settings, inbox, pageKey, pages, managers, summary }: AppShellProps) {
  const [launcher, setLauncher] = useState<HTMLElement | null>(null);
  const dock = useMemo<ManagerDock>(() => ({ launcher }), [launcher]);
  const readingMode = useReadingModeState(pageKey);
  const menu = useMenuWidth();
  const active = groups.flatMap((group) => group.items).find((item) => item.active);
  return (
    <ManagerDockContext value={dock}>
      <ReadingModeProvider value={readingMode}>
        <div
          className="night-workspace"
          data-room={settings?.active ? 'Settings' : active?.label}
          data-menu={menu.collapsed ? 'icons' : undefined}
          data-reading={readingMode.reading ? (pageKey === 'knowledge' ? 'book' : 'focus') : undefined}
          data-reading-moved={readingMode.moved ? 'true' : undefined}>
          <DefaultDesign />
          <header className="shift-mast" aria-label="Nightdokk">
            <MenuToggle collapsed={menu.collapsed} onToggle={menu.toggle} />
            <div className="shift-brand">
              <div className="shift-title">
                <span>Nightdokk</span>
                <span aria-hidden>.</span>
              </div>
              <p>{summary}</p>
            </div>
            <div className="mast-actions">
              {inbox ? <div className="mast-inbox">{inbox}</div> : null}
              {settings ? <SettingsButton onClick={settings.onOpen} active={settings.active} /> : null}
              <ThemeButton />
              <Compass groups={groups} links={mapLinks} project={project} />
            </div>
          </header>
          <div aria-live="polite" className="shell-notice">
            {notice}
          </div>
          <div className="workspace-body">
            <SideNav groups={groups} />
            {pages.map(({ id, ...page }, index) => (
              <ShellPage key={id} {...page} shown={index === pages.length - 1} />
            ))}
          </div>
          <footer className="workspace-tools">
            <FocusToggle />
            {tools}
            <div ref={setLauncher} className="manager-launcher" />
          </footer>
          {managers}
        </div>
      </ReadingModeProvider>
    </ManagerDockContext>
  );
}

function SettingsButton({ onClick, active }: { onClick: () => void; active: boolean }) {
  return (
    <button
      type="button"
      className="mast-button"
      aria-label="Settings"
      title="Settings"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}>
      <Glyph name="settings" size={18} />
    </button>
  );
}
