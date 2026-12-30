import { designOfTicket } from './designPlaces';
import type { Design } from './designs';
import type { Manager } from './managers';
import type { Board, Ticket } from './types';

export function boardIdsOf({ boards }: Pick<Manager, 'boards'>): string[] {
  return boards.filter(({ to }) => to === null).map(({ boardId }) => boardId);
}

export function managerOfBoard(managers: readonly Manager[], boardId: string | undefined): Manager | null {
  if (boardId === undefined) return null;
  return managers.find((manager) => !manager.archivedOn && boardIdsOf(manager).includes(boardId)) ?? null;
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
  manager: Manager,
  { designs, tickets }: { designs: readonly Design[]; tickets: readonly Ticket[] },
): Ticket[] {
  const boardIds = boardIdsOf(manager);
  return tickets.filter((ticket) => {
    const design = designOfTicket(ticket, { designs, tickets });
    return design ? design.manager === manager.name : boardIds.includes(ticket.boardId);
  });
}

export function leadRefusal(managers: readonly Manager[], manager: Manager, board: Board): string | null {
  if (board.projectId !== manager.projectId) return `${board.key} is in another project than ${manager.name}.`;
  if (board.archived) return `${board.key} is in the archive.`;
  const leader = managerOfBoard(managers, board.id);
  return leader ? `${board.key} already has the manager ${leader.name}.` : null;
}

export function withLeader(managers: readonly Manager[], id: string, boardId: string, today: string): Manager[] {
  return managers.map((manager) =>
    manager.id === id
      ? { ...manager, boards: [...manager.boards, { boardId, from: today, to: null }] }
      : withoutBoard(manager, boardId, manager.archivedOn ?? today),
  );
}

export function withoutBoard(manager: Manager, boardId: string, day: string): Manager {
  if (!boardIdsOf(manager).includes(boardId)) return manager;
  return { ...manager, boards: manager.boards.map((lead) => (lead.to === null && lead.boardId === boardId ? { ...lead, to: day } : lead)) };
}

export function restored(manager: Manager, today: string): Manager {
  const { archivedOn, boards } = manager;
  const active = { ...manager, archivedOn: undefined };
  if (!archivedOn || archivedOn === today) return active;
  const ended = boards.map((lead) => (lead.to === null ? { ...lead, to: archivedOn } : lead));
  return { ...active, boards: [...ended, ...boardIdsOf(manager).map((boardId) => ({ boardId, from: today, to: null }))] };
}

export interface PastLead {
  manager: Manager;
  boardId: string;
  from: string;
  to: string;
}

export function pastLeads(managers: readonly Manager[]): PastLead[] {
  return managers
    .flatMap((manager) =>
      manager.boards.flatMap(({ boardId, from, to }) => {
        const end = to ?? manager.archivedOn;
        return end ? [{ manager, boardId, from, to: end }] : [];
      }),
    )
    .sort((a, b) => b.to.localeCompare(a.to) || b.from.localeCompare(a.from));
}
