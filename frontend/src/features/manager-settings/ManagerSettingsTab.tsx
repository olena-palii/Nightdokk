import { useState } from 'react';
import { nameProblem, type Manager } from '@/domain/managers';
import { ManagerNameField } from '@/features/manager-name/ManagerNameField';
import { Part } from '@/features/page-part/Part';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';
import { Button } from '@/ui';
import { WorkSettings } from './WorkSettings';

function useArchive({ id, boardId }: Manager) {
  const { archiveManager, restoreManager } = useManagersStore();
  const { archiveBoard, unarchiveBoard } = useBoardsStore();
  return {
    archive: () => {
      archiveManager(id);
      if (boardId) archiveBoard(boardId);
    },
    restore: () => {
      restoreManager(id);
      if (boardId) unarchiveBoard(boardId);
    },
  };
}

function ArchivedManager({ manager }: { manager: Manager }) {
  const { restore } = useArchive(manager);
  return (
    <div className="space-y-3">
      <p className="text-style-body">This manager is archived. Its records stay as they are.</p>
      <Button onClick={restore}>Restore the manager</Button>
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
  const { archive } = useArchive(manager);
  const { managers } = useManagersStore();
  const last = managers.filter(({ archivedOn }) => !archivedOn).length === 1;
  return (
    <Part
      title="Archive"
      note={
        manager.boardId
          ? 'The manager stops working, and its board goes to the archive too. You can restore both.'
          : 'The manager stops working. You can restore it.'
      }>
      <Button disabled={last} onClick={archive}>
        Archive the manager
      </Button>
    </Part>
  );
}

export function ManagerSettingsTab({ manager }: { manager: Manager }) {
  if (manager.archivedOn) return <ArchivedManager manager={manager} />;
  return (
    <div className="space-y-8">
      <ManagerName manager={manager} />
      <WorkSettings manager={manager} />
      <ArchivePart manager={manager} />
    </div>
  );
}
