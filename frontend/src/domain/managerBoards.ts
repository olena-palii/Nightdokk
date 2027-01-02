import type { Manager } from './managers';
import type { Board } from './types';

export function managerOfBoard(managers: readonly Manager[], boardId: string | undefined): Manager | null {
  if (boardId === undefined) return null;
  return managers.find((manager) => manager.boardId === boardId) ?? null;
}

export function leadRefusal(managers: readonly Manager[], board: Board): string | null {
  if (board.archived) return `${board.key} is in the archive.`;
  if (board.small) return `${board.key} holds small tasks and needs no manager.`;
  const leader = managerOfBoard(managers, board.id);
  return leader ? `${board.key} already has the manager ${leader.name}.` : null;
}

export function isLastActive(managers: readonly Manager[], manager: Manager): boolean {
  return !manager.archivedOn && managers.filter(({ archivedOn }) => !archivedOn).length === 1;
}
