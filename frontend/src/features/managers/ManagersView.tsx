import { Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Manager } from '@/domain/managers';
import type { ManagerTab } from '@/domain/route';
import { SetupButton } from '@/features/agent-setup/SetupButton';
import { ListSplit } from '@/features/list-split/ListSplit';
import { ManagerDetails } from '@/features/manager-details/ManagerDetails';
import { useShownManagers } from '@/features/manager-plan/useShownManagers';
import { NewManagerDialog } from '@/features/new-manager/NewManagerDialog';
import { useManagersStore } from '@/store/managers';
import { BackRow, Button, Input, PageHeader, Tabs, useMediaQuery, SPLIT_ROOM, type TabItem } from '@/ui';
import { ManagerList } from './ManagerList';

export interface ManagersViewProps {
  back?: ReactNode;
  managerId: string | null;
  tab: ManagerTab;
  proofId?: string;
  onOpen: (managerId: string | null, tab: ManagerTab) => void;
  onOpenSetup: (projectId: string | null) => void;
  onOpenFullView: (managerId: string, tab: ManagerTab, proofId: string | undefined) => void;
}

type ListTab = 'active' | 'archived';

const listTabOf = (manager: Manager): ListTab => (manager.archivedOn ? 'archived' : 'active');

function listManagers(managers: readonly Manager[], listTab: ListTab, term: string): Manager[] {
  return managers
    .filter((item) => listTabOf(item) === listTab && [item.name, item.goal].some((text) => text.toLowerCase().includes(term)))
    .sort((a, b) => (b.archivedOn ?? '').localeCompare(a.archivedOn ?? ''));
}

function emptyMessage(listTab: ListTab, term: string): string {
  if (term) return 'No matching managers. Try another name or goal.';
  return listTab === 'archived' ? 'No archived managers in this project.' : 'No managers in this project yet.';
}

export function ManagersView({ back, managerId, tab, proofId, onOpen, onOpenSetup, onOpenFullView }: ManagersViewProps) {
  const { managers, chooseManager } = useManagersStore();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [chosenTab, setChosenTab] = useState<ListTab>('active');
  const visible = useShownManagers();
  const shown = visible.find((item) => item.id === managerId);
  const besideList = useMediaQuery(SPLIT_ROOM);
  const listTab = shown ? listTabOf(shown) : chosenTab;
  const term = query.trim().toLowerCase();
  const listed = listManagers(visible, listTab, term);
  const countOf = (id: ListTab) => visible.filter((item) => listTabOf(item) === id).length;
  const tabs: readonly TabItem<ListTab>[] = [
    { id: 'active', label: 'Active', count: countOf('active') },
    { id: 'archived', label: 'Archived', count: countOf('archived') },
  ];

  const open = (id: string) => {
    if (managers.some((item) => item.id === id && !item.archivedOn)) chooseManager(id);
    onOpen(id, tab);
  };
  const showList = (next: ListTab) => {
    setChosenTab(next);
    onOpen(null, 'overview');
  };

  return (
    <section aria-label="Managers" className="flex h-full min-h-0 flex-col">
      {shown && !besideList ? (
        (back ?? <BackRow destination="Managers" onBack={() => showList(listTab)} />)
      ) : (
        <>
          {back}
          <PageHeader
            title="Managers"
            actionsClassName="flex-nowrap"
            actions={
              <>
                <SetupButton onClick={() => onOpenSetup(shown?.projectId ?? null)} />
                <Button size="sm" variant="primary" aria-haspopup="dialog" onClick={() => setCreating(true)}>
                  <Plus size={14} aria-hidden /> Create new
                </Button>
                <Input
                  type="search"
                  className="w-60 max-w-full min-w-0 shrink"
                  aria-label="Search managers"
                  placeholder="Search by name or goal…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </>
            }
          />
        </>
      )}
      <ListSplit
        header={
          <div className="shrink-0">
            <Tabs label="Managers view sections" tabs={tabs} value={listTab} onChange={showList} />
          </div>
        }
        listKey={listTab}
        listLabel="List of managers"
        emptyText={listed.length === 0 ? emptyMessage(listTab, term) : null}
        list={<ManagerList managers={listed} archived={listTab === 'archived'} selectedId={shown?.id} onSelect={open} />}
        resizeLabel="Resize manager details"
        details={
          shown ? (
            <ManagerDetails
              manager={shown}
              tab={tab}
              proofId={proofId}
              onTabChange={(next) => onOpen(shown.id, next)}
              onClose={() => showList(listTab)}
              onOpenFullView={() => onOpenFullView(shown.id, tab, proofId)}
            />
          ) : null
        }
      />
      {creating ? (
        <NewManagerDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            onOpen(id, 'overview');
          }}
        />
      ) : null}
    </section>
  );
}
