import { blockedTaskCount, openDependencies } from './dependencies';
import { canCancelRun } from './runState';
import { isStartColumn, runColumn, taskRun, withoutAgent } from './tasks';
import { groupParts, isWontDo } from './tickets';
import type { BoardColumn, Run, Ticket } from './types';

export interface TicketBook {
  partsOf: (ticket: Ticket) => readonly Ticket[];
  columnOf: (ticket: Ticket) => BoardColumn;
  isDone: (ticket: Ticket) => boolean;
  blocksNobody: (ticket: Ticket) => boolean;
  blockersOf: (ticket: Ticket) => readonly Ticket[];
  workBefore: (ticket: Ticket) => readonly Ticket[];
  blocksCount: (ticket: Ticket) => number;
  splitRefusal: (ticket: Ticket) => string | null;
  canTakeRun: (ticket: Ticket) => boolean;
  moveRefusal: (ticket: Ticket, column: BoardColumn) => string | null;
  wontDoRefusal: (ticket: Ticket) => string | null;
}

function remembered<T>(compute: (ticket: Ticket) => T): (ticket: Ticket) => T {
  const known = new Map<Ticket, T>();
  return (ticket) => {
    const value = known.get(ticket) ?? compute(ticket);
    known.set(ticket, value);
    return value;
  };
}

export function ticketBook(tickets: readonly Ticket[], runs: readonly Run[]): TicketBook {
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const parts = groupParts(tickets);

  const partsOf = ({ id }: Ticket) => parts.get(id) ?? [];
  const ownColumn = (ticket: Ticket): BoardColumn => {
    if (ticket.work.kind === 'human') return ticket.work.column;
    const run = taskRun(ticket, runsById);
    return run ? runColumn(run) : 'ready';
  };

  const isDone = remembered((ticket): boolean => {
    return ownColumn(ticket) === 'done' && partsOf(ticket).every(isDone);
  });
  const blocksNobody = (ticket: Ticket) => isDone(ticket) && !isWontDo(ticket);
  const blockersOf = remembered((ticket): readonly Ticket[] => {
    const parent = ticket.parentId === null ? undefined : ticketsById.get(ticket.parentId);
    return [...new Set([...openDependencies(ticket, ticketsById, blocksNobody), ...(parent ? blockersOf(parent) : [])])];
  });
  const unfinishedParts = (ticket: Ticket): readonly Ticket[] => {
    const open = partsOf(ticket).filter((part) => !isDone(part));
    return open.length > 0 ? open.flatMap(unfinishedParts) : [ticket];
  };
  const workBefore = (ticket: Ticket) => [...new Set(blockersOf(ticket).flatMap(unfinishedParts))];

  const blocksCount = remembered((ticket) => (blocksNobody(ticket) ? 0 : blockedTaskCount(ticket.id, tickets, isDone)));

  const columnFromParts = (inside: readonly Ticket[]): BoardColumn => {
    if (inside.every(isDone)) return 'review';
    const columns = inside.map(columnOf);
    if (columns.some((column) => !isStartColumn(column))) return 'doing';
    return columns.includes('ready') ? 'ready' : 'backlog';
  };
  const columnOf = remembered((ticket): BoardColumn => {
    if (isDone(ticket)) return 'done';
    const inside = partsOf(ticket);
    if (inside.length > 0) return columnFromParts(inside);
    const column = ownColumn(ticket);
    if (!isStartColumn(column)) return column;
    return blockersOf(ticket).length > 0 ? 'backlog' : 'ready';
  });

  const waitsText = (ticket: Ticket) =>
    `${ticket.key} waits for ${blockersOf(ticket)
      .map(({ key }) => key)
      .join(', ')}.`;

  const splitRefusal = (ticket: Ticket) =>
    ticket.work.kind === 'agent' && !isDone(ticket) ? `${ticket.key} has an agent, and only a ticket without parts can have one.` : null;

  const canTakeRun = (ticket: Ticket) => ticket.work.kind !== 'agent' && partsOf(ticket).length === 0 && !isDone(ticket);

  const closingRefusal = (ticket: Ticket, column: BoardColumn): string | null => {
    const ends: readonly BoardColumn[] = ['review', 'done'];
    return ends.includes(columnOf(ticket)) && ends.includes(column) ? null : `${ticket.key} has parts, so its status follows them.`;
  };

  const startRefusal = (ticket: Ticket, column: BoardColumn): string | null => {
    const blocked = blockersOf(ticket).length > 0;
    const neverStarted = columnOf(ticket) === 'backlog' || (isWontDo(ticket) && !isStartColumn(column));
    if (blocked && neverStarted) return waitsText(ticket);
    if (!isStartColumn(column) || column === (blocked ? 'backlog' : 'ready')) return null;
    return blocked ? waitsText(ticket) : `Nothing blocks ${ticket.key}, so it cannot go to Waiting.`;
  };

  const moveRefusal = (ticket: Ticket, column: BoardColumn): string | null => {
    const hasParts = partsOf(ticket).length > 0;
    if (ticket.work.kind !== 'human' && !hasParts) return `${ticket.key} is assigned to an agent, so its status follows the run.`;
    if (columnOf(ticket) === column) return null;
    return hasParts ? closingRefusal(ticket, column) : startRefusal(ticket, column);
  };

  const wontDoRefusal = (ticket: Ticket): string | null => {
    if (isDone(ticket)) return `${ticket.key} is already done.`;
    const open = partsOf(ticket).filter((part) => !isDone(part));
    if (open.length > 0) return `${ticket.key} has open parts: ${open.map(({ key }) => key).join(', ')}.`;
    const run = taskRun(ticket, runsById);
    return run && canCancelRun(run) ? `An agent works on ${ticket.key}. Cancel its run first.` : null;
  };

  return {
    partsOf,
    columnOf,
    isDone,
    blocksNobody,
    blockersOf,
    workBefore,
    blocksCount,
    splitRefusal,
    canTakeRun,
    moveRefusal,
    wontDoRefusal,
  };
}

export function withStatusFromParts(tickets: readonly Ticket[], runs: readonly Run[]): Ticket[] {
  const { partsOf, isDone } = ticketBook(tickets, runs);
  return tickets.map((ticket) => {
    const { work } = ticket;
    if (partsOf(ticket).length === 0 || isDone(ticket) || (work.kind === 'human' && work.column === 'backlog')) return ticket;
    return withoutAgent(ticket, { kind: 'human', column: 'backlog' });
  });
}
