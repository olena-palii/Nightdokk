import { useMemo, useState, type ReactNode, type Ref } from 'react';
import { Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Glyph, ManagerDockContext, PageHeadContext, type ManagerDock, type WorkspaceNavGroup } from '@/ui';
import { DefaultDesign } from '@/features/appearance/DefaultDesign';
import { ThemeButton } from '@/features/appearance/ThemeButton';
import { Compass } from './Compass';
import { SideNav } from './SideNav';
import { useMenuWidth } from './menuWidth';
import { ReadingModeProvider, useReadingMode, useReadingModeState } from './readingMode';

interface AppShellProps {
  groups: readonly WorkspaceNavGroup[];
  summary: ReactNode;
  project?: { name: string; icon: ReactNode };
  footerLinks?: ReactNode;
  onSettings: () => void;
  settingsActive: boolean;
  inbox?: ReactNode;
  tools?: ReactNode;
  pageKey: string;
  scrollRef?: Ref<HTMLDivElement>;
  mainClassName: string;
  children: ReactNode;
  managers?: ReactNode;
}

function FocusToggle() {
  const readingMode = useReadingMode();
  return (
    <button
      type="button"
      className="focus-toggle"
      aria-label={readingMode.reading ? 'Exit focus mode' : 'Enter focus mode'}
      title={readingMode.reading ? 'Exit focus mode (Esc)' : 'Focus on this page'}
      onClick={() => readingMode.setReading(!readingMode.reading)}>
      {readingMode.reading ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
    </button>
  );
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

export function AppShell({
  groups,
  project,
  footerLinks,
  tools,
  onSettings,
  settingsActive,
  inbox,
  pageKey,
  scrollRef,
  mainClassName,
  children,
  managers,
  summary,
}: AppShellProps) {
  const [launcher, setLauncher] = useState<HTMLElement | null>(null);
  const [headElement, setHeadSlot] = useState<HTMLElement | null>(null);
  const headSlot = useMemo(() => ({ element: headElement, trailing: <FocusToggle /> }), [headElement]);
  const dock = useMemo<ManagerDock>(() => ({ launcher }), [launcher]);
  const readingMode = useReadingModeState(pageKey);
  const menu = useMenuWidth();
  const active = groups.flatMap((group) => group.items).find((item) => item.active);
  return (
    <ManagerDockContext value={dock}>
      <ReadingModeProvider value={readingMode}>
        <div
          className="night-workspace"
          data-room={settingsActive ? 'Settings' : active?.label}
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
              <SettingsButton onClick={onSettings} active={settingsActive} />
              <ThemeButton />
              <Compass groups={groups} footer={footerLinks} project={project} />
            </div>
          </header>
          <div className="workspace-body">
            <SideNav groups={groups} />
            <div className="workspace-page">
              <div ref={setHeadSlot} className="page-head-slot" />
              <PageHeadContext value={headSlot}>
                <div ref={scrollRef} className="workspace-scroll" key={pageKey}>
                  <main className={mainClassName}>{children}</main>
                </div>
              </PageHeadContext>
            </div>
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
