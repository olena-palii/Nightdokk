import { designOfTicket } from './designPlaces';
import type { Design } from './designs';
import { withMember } from './lists';
import type { Manager } from './managers';
import type { Board, Ticket } from './types';

export function managerOfBoard(managers: readonly Manager[], boardId: string | undefined): Manager | null {
  if (boardId === undefined) return null;
  return managers.find((manager) => !manager.archivedOn && manager.boardIds.includes(boardId)) ?? null;
}

export function managerOfTicket(
  ticket: Ticket,
  { managers, designs, tickets }: { managers: readonly Manager[]; designs: readonly Design[]; tickets: readonly Ticket[] },
): Manager | null {
  const design = designOfTicket(ticket, { designs, tickets });
  if (design) return managers.find(({ name, archivedOn }) => !archivedOn && name === design.manager) ?? null;
  return managerOfBoard(managers, ticket.boardId);
}

export function ticketsOfManager(
  { name, boardIds }: Manager,
  { designs, tickets }: { designs: readonly Design[]; tickets: readonly Ticket[] },
): Ticket[] {
  return tickets.filter((ticket) => {
    const design = designOfTicket(ticket, { designs, tickets });
    return design ? design.manager === name : boardIds.includes(ticket.boardId);
  });
}

export function leadRefusal(managers: readonly Manager[], manager: Manager, board: Board): string | null {
  if (board.projectId !== manager.projectId) return `${board.key} is in another project than ${manager.name}.`;
  if (board.archived) return `${board.key} is in the archive.`;
  const leader = managerOfBoard(managers, board.id);
  return leader ? `${board.key} already has the manager ${leader.name}.` : null;
}

export function withLeader(managers: readonly Manager[], id: string, boardId: string): Manager[] {
  return managers.map((manager) => {
    if (manager.id === id) return { ...manager, boardIds: [...manager.boardIds, boardId] };
    return manager.boardIds.includes(boardId) ? { ...manager, boardIds: withMember(manager.boardIds, boardId, false) } : manager;
  });
}
