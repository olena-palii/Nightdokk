import { isStartColumn, runColumn, runIdsOf, taskRun } from './tasks';
import { ticketBook, type TicketBook } from './ticketBook';
import { isWontDo } from './tickets';
import type { BoardColumn, Run, StatusChange, Ticket } from './types';

export interface TicketsAndRuns {
  tickets: readonly Ticket[];
  runs: readonly Run[];
}

type Cause = Pick<StatusChange, 'by' | 'reason'>;

interface Moment {
  book: TicketBook;
  ticketsById: ReadonlyMap<string, Ticket>;
  runsById: ReadonlyMap<string, Run>;
}

interface Change {
  was: Ticket;
  ticket: Ticket;
  from: BoardColumn;
  to: BoardColumn;
  before: Moment;
  now: Moment;
}

function momentOf({ tickets, runs }: TicketsAndRuns): Moment {
  return {
    book: ticketBook(tickets, runs),
    ticketsById: new Map(tickets.map((ticket) => [ticket.id, ticket])),
    runsById: new Map(runs.map((run) => [run.id, run])),
  };
}

const you = (reason: string): Cause => ({ by: 'You', reason });
const agent = (reason: string): Cause => ({ by: 'Agent', reason });
const computed = (reason: string): Cause => ({ by: 'Nightdokk', reason });
const keysOf = (tickets: readonly Ticket[]) => tickets.map(({ key }) => key).join(', ');

export function runCause(run: Run, continues: boolean): Cause {
  if (run.status.state === 'cancelled') return you('Cancelled by you');
  if (run.status.state === 'failed') return agent('Run failed');
  const column = runColumn(run);
  if (column === 'done') return run.verdict?.decision === 'approved' ? { by: 'Manager', reason: 'Merged' } : you('Merged');
  if (column === 'review') return agent('Ready for review');
  return agent(continues ? 'Run continued' : 'Run started');
}

function causeFromRun({ was, ticket, from, before, now }: Change): Cause | null {
  const run = taskRun(ticket, now.runsById);
  if (!run) return null;
  const old = taskRun(was, before.runsById);
  if (old?.id === run.id && runColumn(old) === runColumn(run)) return null;
  return runCause(run, !isStartColumn(from));
}

const closedCause = (ticket: Ticket) => you(isWontDo(ticket) ? "Won't do" : 'Closed by you');

function causeFromParts({ ticket, from, to, before, now }: Change): Cause {
  const { partsOf, columnOf, isDone } = now.book;
  const parts = partsOf(ticket);
  if (to === 'done') return closedCause(ticket);
  if (to === 'review') return from === 'done' ? you('Opened again') : computed('All parts done');
  if (from === 'done' || from === 'review') {
    const open = parts.filter((part) => !isDone(part));
    const added = open.find(({ id }) => before.ticketsById.get(id)?.parentId !== ticket.id);
    return computed(added ? `${added.key} was added` : `${keysOf(open.slice(0, 1))} is open again`);
  }
  if (to === 'doing') return computed(`${keysOf(parts.filter((part) => !isStartColumn(columnOf(part))).slice(0, 1))} was started`);
  return computed(
    to === 'ready' ? `${keysOf(parts.filter((part) => columnOf(part) === 'ready').slice(0, 1))} can start` : 'Its parts wait',
  );
}

function causeOfReady({ was, from, before, now }: Change): Cause {
  if (from !== 'backlog') return you('Moved by you');
  const finished = before.book.blockersOf(was).filter(({ id }) => {
    const blocker = now.ticketsById.get(id);
    return blocker !== undefined && now.book.blocksNobody(blocker);
  });
  return computed(finished.length > 0 ? `${keysOf(finished)} done` : 'Nothing blocks it now');
}

function isUnlinked({ was, ticket, from, to }: Change): boolean {
  const getsFree = from === 'backlog' && to === 'ready';
  return was.work.kind === 'agent' && !runIdsOf(ticket).includes(was.work.runId) && !getsFree;
}

const YOUR_MOVES: Record<BoardColumn, string> = {
  backlog: 'Moved by you',
  ready: 'Moved by you',
  doing: 'Started by you',
  review: 'Moved by you',
  done: 'Closed by you',
};

const yourMove = (ticket: Ticket, to: BoardColumn) => (to === 'done' ? closedCause(ticket) : you(YOUR_MOVES[to]));

function causeOf(change: Change): Cause {
  const { was, ticket, to, before, now } = change;
  if (now.book.partsOf(ticket).length > 0) return causeFromParts(change);
  const fromRun = causeFromRun(change);
  if (fromRun) return fromRun;
  if (to === 'backlog') return computed(`Waits for ${keysOf(now.book.blockersOf(ticket))}`);
  if (before.book.partsOf(was).length > 0) return computed('It has no parts now');
  if (isUnlinked(change)) return you('Run unlinked');
  if (to === 'ready') return causeOfReady(change);
  return yourMove(ticket, to);
}

export function withHistory(previous: TicketsAndRuns, next: TicketsAndRuns, at: string): Ticket[] {
  const [before, now] = [momentOf(previous), momentOf(next)];
  return next.tickets.map((ticket) => {
    const { history = [] } = ticket;
    const from = history.at(-1)?.to ?? null;
    const to = now.book.columnOf(ticket);
    if (from === to) return ticket;
    const was = before.ticketsById.get(ticket.id);
    const cause = was && from ? causeOf({ was, ticket, from, to, before, now }) : you('Created');
    return { ...ticket, history: [...history, { at, from, to, ...cause }] };
  });
}
