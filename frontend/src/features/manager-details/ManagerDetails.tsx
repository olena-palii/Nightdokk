import type { ReactNode } from 'react';
import { openQuestions } from '@/domain/designs';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import type { Manager } from '@/domain/managers';
import { useDesignsAsking } from '@/features/design-questions/useDesignsAsking';
import { dayHeading } from '@/domain/runDays';
import { dayOf } from '@/domain/today';
import type { ManagerTab } from '@/domain/route';
import { EmojiPicker } from '@/features/emoji-picker/EmojiPicker';
import { FullViewContext } from '@/features/record-text/fullView';
import { QuestionsTab } from '@/features/manager-questions/QuestionsTab';
import { ManagerSettingsTab } from '@/features/manager-settings/ManagerSettingsTab';
import { ProofTab } from '@/features/manager-proof/ProofTab';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useManagersStore } from '@/store/managers';
import { useBoardsStore } from '@/store/boards';
import { BackRow, Button, Panel, Glyph, Portrait, SPLIT_ROOM, Tabs, useKeptScroll, useMediaQuery, type TabItem } from '@/ui';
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

function tabsOf({ archivedOn, lead }: Manager, open: number): readonly TabItem<ManagerTab>[] {
  const tabs = lead ? TABS.filter(({ id }) => id !== 'plan') : TABS;
  return tabs.map((tab) => (tab.id === 'questions' && open > 0 && !archivedOn ? { ...tab, count: open } : tab));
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
      return <QuestionsTab manager={manager} withDesigns />;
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

interface OpenManager extends OpenTab {
  onTabChange: (tab: ManagerTab) => void;
}

interface ManagerCardProps extends OpenManager {
  titleTag: 'h1' | 'h2';
  actions?: ReactNode;
}

function ManagerCard({ manager, tab, proofId, onTabChange, titleTag: Title, actions }: ManagerCardProps) {
  const { changeEmoji } = useManagersStore();
  const { boards } = useBoardsStore();
  const board = boards.find(({ id }) => id === manager.boardId);
  const finished = useDesignFinished();
  const open = useDesignsAsking(manager).reduce(
    (sum, design) => sum + openQuestions(design, finished(design)).length,
    manager.questions.length,
  );
  return (
    <Panel as="section" aria-label={manager.name} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="space-y-0.5 px-5 pt-4 pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {manager.archivedOn ? (
              <Portrait emoji={manager.emoji} />
            ) : (
              <EmojiPicker
                label={`Change the emoji of ${manager.name}`}
                value={manager.emoji}
                onChange={(emoji) => changeEmoji(manager.id, emoji)}
              />
            )}
            <Title className="text-style-title">{manager.name}</Title>
          </div>
          {actions}
        </div>
        <p className="run-meta">
          {manager.projectId ? <ProjectLabel projectId={manager.projectId} /> : <span>All projects</span>}
          {board ? (
            <RecordLink to={{ page: 'boards', boardId: board.id }}>
              Board {board.key} {board.name}
            </RecordLink>
          ) : null}
          {manager.archivedOn ? <span>archived {dayHeading(dayOf(manager.archivedOn)).date}</span> : null}
        </p>
      </header>
      <Tabs label="Manager details" tabs={tabsOf(manager, open)} value={tab} onChange={onTabChange} className="shrink-0 px-3" />
      <TabPanel key={`${manager.id}-${tab}`} manager={manager} tab={tab} proofId={proofId} />
    </Panel>
  );
}

export function ManagerDetails({ onClose, onOpenFullView, ...card }: OpenManager & { onClose: () => void; onOpenFullView: () => void }) {
  return (
    <ManagerCard
      {...card}
      titleTag={useMediaQuery(SPLIT_ROOM) ? 'h2' : 'h1'}
      actions={
        <div className="flex shrink-0 items-center gap-1 no-split:hidden">
          <Button variant="secondary" size="sm" onClick={onOpenFullView}>
            Full view
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close manager details">
            Close
          </Button>
        </div>
      }
    />
  );
}

export function ManagerFullView({ backLabel, onBack, ...card }: OpenManager & { backLabel: string; onBack: () => void }) {
  return (
    <FullViewContext value>
      <section aria-label="Manager" className="flex h-full min-h-0 flex-col">
        <BackRow destination={backLabel} onBack={onBack} />
        <ManagerCard {...card} titleTag="h1" />
      </section>
    </FullViewContext>
  );
}
