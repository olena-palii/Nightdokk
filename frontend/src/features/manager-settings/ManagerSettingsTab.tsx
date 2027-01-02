import { useState } from 'react';
import { isLastActive } from '@/domain/managerBoards';
import { nameProblem, type Manager } from '@/domain/managers';
import { useOpenTicketsNote } from '@/features/archive-board/useOpenTicketsNote';
import { ManagerNameField } from '@/features/manager-name/ManagerNameField';
import { Part } from '@/features/page-part/Part';
import { useManagersStore } from '@/store/managers';
import { Button } from '@/ui';
import { WorkSettings } from './WorkSettings';

function ArchivedManager({ manager }: { manager: Manager }) {
  const { restoreManager } = useManagersStore();
  return (
    <div className="space-y-3">
      <p className="text-style-body">This manager is archived. Its records stay as they are.</p>
      <Button onClick={() => restoreManager(manager.id)}>Restore the manager</Button>
    </div>
  );
}

function ManagerName({ manager }: { manager: Manager }) {
  const { managers, renameManager } = useManagersStore();
  const [draft, setDraft] = useState(manager.name);
  const others = managers.filter(({ id }) => id !== manager.id).map(({ name }) => name);
  const change = (name: string) => {
    setDraft(name);
    if (!nameProblem(name, others)) renameManager(manager.id, name.trim());
  };
  return <ManagerNameField value={draft} problem={nameProblem(draft, others)} onChange={change} />;
}

function ArchivePart({ manager }: { manager: Manager }) {
  const { managers, archiveManager } = useManagersStore();
  const openTickets = useOpenTicketsNote(manager.boardId);
  return (
    <Part
      title="Archive"
      note={
        manager.boardId
          ? `The manager stops working, and its board goes to the archive too. ${openTickets} You can restore them together.`
          : 'The manager stops working. You can restore it.'
      }>
      <Button disabled={isLastActive(managers, manager)} onClick={() => archiveManager(manager.id)}>
        Archive the manager
      </Button>
    </Part>
  );
}

export function ManagerSettingsTab({ manager }: { manager: Manager }) {
  if (manager.archivedOn) return <ArchivedManager manager={manager} />;
  return (
    <div className="space-y-8">
      {manager.lead ? null : <ManagerName manager={manager} />}
      <WorkSettings manager={manager} />
      {manager.lead ? null : <ArchivePart manager={manager} />}
    </div>
  );
}
