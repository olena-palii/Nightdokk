import { ticketBook } from '@/domain/ticketBook';
import { runCause, type TicketsAndRuns } from '@/domain/ticketHistory';
import { TODAY } from '@/domain/today';
import { isWontDo } from '@/domain/tickets';
import type { BoardColumn, Run, StatusChange, Ticket } from '@/domain/types';

const MINUTE = 60_000;
const DAY = 24 * 60;
const STEP = 3 * 60 + 17;

const PATHS: Record<BoardColumn, readonly BoardColumn[]> = {
  backlog: ['backlog'],
  ready: ['ready'],
  doing: ['ready', 'doing'],
  review: ['ready', 'doing', 'review'],
  done: ['ready', 'doing', 'review', 'done'],
};

function momentBefore(minutes: number): string {
  return new Date(Date.parse(`${TODAY}T23:59:00Z`) - minutes * MINUTE).toISOString().slice(0, 16).replace('T', ' ');
}

type Cause = Pick<StatusChange, 'by' | 'reason'>;

const HUMAN: Record<BoardColumn, string> = {
  backlog: 'Created',
  ready: 'Created',
  doing: 'Started by you',
  review: 'Moved by you',
  done: 'Closed by you',
};

function causeFromParts(to: BoardColumn, [first]: readonly Ticket[]): Cause | null {
  if (!first || (to !== 'review' && to !== 'doing')) return null;
  return { by: 'Nightdokk', reason: to === 'review' ? 'All parts done' : `${first.key} was started` };
}

function causeFromRun(to: BoardColumn, run: Run): Cause {
  if (to === 'done') return runCause(run, true);
  return { by: 'Agent', reason: to === 'review' ? 'Ready for review' : 'Run started' };
}

function causeOf(to: BoardColumn, run: Run | undefined, parts: readonly Ticket[]): Cause {
  const human = { by: 'You', reason: HUMAN[to] };
  if (to === 'backlog' || to === 'ready') return human;
  return causeFromParts(to, parts) ?? (run ? causeFromRun(to, run) : human);
}

export function withMockHistory({ tickets, runs }: TicketsAndRuns): Ticket[] {
  const { columnOf, partsOf } = ticketBook(tickets, runs);
  return tickets.map((ticket, index) => {
    if (ticket.history) return ticket;
    const { work } = ticket;
    const run = work.kind === 'agent' ? runs.find(({ id }) => id === work.runId) : undefined;
    const now = columnOf(ticket);
    const parts = partsOf(ticket).filter((part) => !['backlog', 'ready'].includes(columnOf(part)));
    const steps = PATHS[now].map((to) => ({ to, ...causeOf(to, run, parts), ...(to === 'done' && isWontDo(ticket) ? { reason: "Won't do" } : {}) }));
    if (run && (now === 'ready' || now === 'backlog')) {
      steps.push({ to: 'doing', by: 'Agent', reason: 'Run started' }, { to: now, ...runCause(run, false) });
    }
    const last = run ? run.updatedMinAgo : (index % 6) * DAY + 45;
    const history = steps.map(
      (step, place): StatusChange => ({
        at: momentBefore(last + (steps.length - 1 - place) * STEP),
        from: steps[place - 1]?.to ?? null,
        ...step,
      }),
    );
    return { ...ticket, history };
  });
}
