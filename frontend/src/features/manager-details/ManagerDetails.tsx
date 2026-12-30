import type { Manager } from '@/domain/managers';
import { dayHeading } from '@/domain/runDays';
import type { ManagerTab } from '@/domain/route';
import { QuestionsTab } from '@/features/manager-questions/QuestionsTab';
import { ManagerSettingsTab } from '@/features/manager-settings/ManagerSettingsTab';
import { ProofTab } from '@/features/manager-proof/ProofTab';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useBoardsStore } from '@/store/boards';
import { Button, Panel, Glyph, Portrait, SPLIT_ROOM, Tabs, useKeptScroll, useMediaQuery, type TabItem } from '@/ui';
import { LogTab } from './LogTab';
import { ManagerOverview } from './ManagerOverview';
import { PlanTab } from './PlanTab';

const TABS: readonly TabItem<ManagerTab>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'plan', label: 'Plan' },
  { id: 'log', label: 'Log' },
  { id: 'proof', label: 'Proof of work' },
  { id: 'questions', label: 'Questions' },
  { id: 'settings', label: 'Settings', icon: <Glyph name="settings" size={16} />, atEnd: true },
];

function tabsOf({ questions, archivedOn }: Manager): readonly TabItem<ManagerTab>[] {
  return TABS.map((tab) => (tab.id === 'questions' && questions.length > 0 && !archivedOn ? { ...tab, count: questions.length } : tab));
}

interface OpenTab {
  manager: Manager;
  tab: ManagerTab;
  proofId?: string;
}

function TabContent({ manager, tab, proofId }: OpenTab) {
  switch (tab) {
    case 'overview':
      return <ManagerOverview manager={manager} />;
    case 'plan':
      return <PlanTab manager={manager} />;
    case 'log':
      return <LogTab manager={manager} />;
    case 'proof':
      return <ProofTab manager={manager} proofId={proofId} />;
    case 'questions':
      return <QuestionsTab manager={manager} />;
    case 'settings':
      return <ManagerSettingsTab manager={manager} />;
  }
}

function TabPanel(open: OpenTab) {
  const scroll = useKeptScroll(`${open.manager.id}-${open.tab}`, open.proofId !== undefined);
  return (
    <div {...scroll} role="tabpanel" aria-label={open.tab} className="relative min-h-0 flex-1 overflow-y-auto px-5 py-5">
      <TabContent {...open} />
    </div>
  );
}

interface ManagerDetailsProps extends OpenTab {
  onTabChange: (tab: ManagerTab) => void;
  onClose: () => void;
}

export function ManagerDetails({ manager, tab, proofId, onTabChange, onClose }: ManagerDetailsProps) {
  const { boards } = useBoardsStore();
  const board = boards.find((item) => item.id === manager.boardId);
  const Title = useMediaQuery(SPLIT_ROOM) ? 'h2' : 'h1';
  return (
    <Panel as="section" aria-label={manager.name} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="space-y-0.5 px-5 pt-4 pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Portrait emoji={manager.emoji} />
            <Title className="text-style-title">{manager.name}</Title>
          </div>
          <Button variant="ghost" size="sm" className="no-split:hidden" onClick={onClose} aria-label="Close manager details">
            Close
          </Button>
        </div>
        <p className="run-meta">
          {manager.projectId ? <ProjectLabel projectId={manager.projectId} /> : <span>All projects</span>}
          {board ? (
            <RecordLink to={{ page: 'boards', boardId: board.id }}>
              Board {board.key} {board.name}
            </RecordLink>
          ) : null}
          {manager.archivedOn ? <span>archived {dayHeading(manager.archivedOn).date}</span> : null}
        </p>
      </header>
      <Tabs label="Manager details" tabs={tabsOf(manager)} value={tab} onChange={onTabChange} className="shrink-0 px-3" />
      <TabPanel key={`${manager.id}-${tab}`} manager={manager} tab={tab} proofId={proofId} />
    </Panel>
  );
}
