import { useState, type ReactNode } from 'react';
import type { ManagerTab } from '@/domain/route';
import { ListSplit } from '@/features/list-split/ListSplit';
import { ManagerDetails } from '@/features/manager-details/ManagerDetails';
import { useShownManagers } from '@/features/manager-plan/useShownManagers';
import { BackRow, Input, PageHeader, useMediaQuery, SPLIT_ROOM } from '@/ui';
import { ManagerList } from './ManagerList';

export interface ManagersViewProps {
  back?: ReactNode;
  managerId: string | null;
  tab: ManagerTab;
  proofId?: string;
  onOpen: (managerId: string | null, tab: ManagerTab) => void;
}

export function ManagersView({ back, managerId, tab, proofId, onOpen }: ManagersViewProps) {
  const [query, setQuery] = useState('');
  const managers = useShownManagers();
  const shown = managers.find(({ id }) => id === managerId);
  const besideList = useMediaQuery(SPLIT_ROOM);
  const term = query.trim().toLowerCase();
  const listed = managers.filter(({ name, goal }) => [name, goal].some((text) => text.toLowerCase().includes(term)));
  const showList = () => onOpen(null, 'overview');

  return (
    <section aria-label="Managers" className="flex h-full min-h-0 flex-col">
      {shown && !besideList ? (
        (back ?? <BackRow destination="Managers" onBack={showList} />)
      ) : (
        <>
          {back}
          <PageHeader
            title="Managers"
            actions={
              <Input
                type="search"
                className="w-60 max-w-full"
                aria-label="Search managers"
                placeholder="Search by name or goal…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            }
          />
        </>
      )}
      <ListSplit
        listKey="managers"
        listLabel="List of managers"
        emptyText={listed.length > 0 ? null : term ? 'No matching managers. Try another name or goal.' : 'No managers in this project yet.'}
        list={<ManagerList managers={listed} selectedId={shown?.id} onSelect={(id) => onOpen(id, tab)} />}
        resizeLabel="Resize manager details"
        details={
          shown ? (
            <ManagerDetails manager={shown} tab={tab} proofId={proofId} onTabChange={(next) => onOpen(shown.id, next)} onClose={showList} />
          ) : null
        }
      />
    </section>
  );
}
