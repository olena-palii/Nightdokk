import { useMemo } from 'react';
import type { Design } from '@/domain/designs';
import { patchById } from '@/domain/lists';
import { managerOfBoard } from '@/domain/managerBoards';
import { afterArchive, afterRestore } from '@/domain/managerDesigns';
import type { Manager } from '@/domain/managers';
import type { Board } from '@/domain/types';
import { momentNow } from '@/prototype/clock';
import type { BoardsStore } from '@/store/boards';
import type { ManagersStore } from '@/store/managers';
import type { Setter } from './setter';

export interface ArchiveSources {
  managers: readonly Manager[];
  setManagers: Setter<readonly Manager[]>;
  setBoards: Setter<Board[]>;
  changeDesigns: (next: (designs: readonly Design[]) => Design[]) => void;
}

export type BoardArchive = Pick<BoardsStore, 'archiveBoard' | 'unarchiveBoard'>;
type ManagerArchive = Pick<ManagersStore, 'archiveManager' | 'restoreManager'>;

export function managerById(managers: readonly Manager[], id: string): Manager {
  const manager = managers.find((item) => item.id === id);
  if (!manager) throw new Error(`Unknown manager ${id}`);
  return manager;
}

export function useMockArchive({ managers, setManagers, setBoards, changeDesigns }: ArchiveSources): {
  ofBoards: BoardArchive;
  ofManagers: ManagerArchive;
} {
  return useMemo(() => {
    const setArchived = (manager: Manager | null, boardId: string | null, archived: boolean) => {
      if (boardId !== null) setBoards((current) => patchById(current, boardId, { archived }));
      if (!manager || Boolean(manager.archivedOn) === archived) return;
      const at = momentNow();
      changeDesigns((designs) => (archived ? afterArchive(designs, manager.name, at) : afterRestore(designs, manager, at)));
      setManagers((current) => patchById(current, manager.id, { archivedOn: archived ? at : undefined }));
    };
    const board = (id: string, archived: boolean) => setArchived(managerOfBoard(managers, id), id, archived);
    const withItsBoard = (id: string, archived: boolean) => {
      const manager = managerById(managers, id);
      setArchived(manager, manager.boardId, archived);
    };
    return {
      ofBoards: { archiveBoard: (id) => board(id, true), unarchiveBoard: (id) => board(id, false) },
      ofManagers: { archiveManager: (id) => withItsBoard(id, true), restoreManager: (id) => withItsBoard(id, false) },
    };
  }, [managers, setManagers, setBoards, changeDesigns]);
}
