import fc from 'fast-check';
import { expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { needsYourPermission, statusNote, statusReasons } from './statusReason';
import { ticketBook } from './ticketBook';
import { newTicket } from './tickets';
import { boardColumns, type Run, type RunStatus, type Ticket } from './types';

const [seed] = PAST_RUNS as [Run, ...Run[]];
const at = (key: string, fields: Partial<Ticket> = {}) => newTicket({ id: key, key, boardId: 'board', title: key, ...fields });
const ofRun = (fields: Partial<Run>): Run => ({ ...seed, id: 'run', pr: null, stage: 'implement', planning: undefined, ...fields });

function reasonsOf(ticket: Ticket, others: readonly Ticket[] = [], run: Run | null = null) {
  const book = ticketBook([ticket, ...others], run ? [run] : []);
  return { note: statusNote(ticket, run, book), reasons: statusReasons(ticket, run, book), column: book.columnOf(ticket) };
}

it('shows why an agent stopped until you allow a new run, also while something blocks the ticket', () => {
  const stopped = fc.constantFrom<RunStatus>({ state: 'failed' }, { state: 'cancelled' });
  fc.assert(
    fc.property(stopped, fc.boolean(), fc.boolean(), (status, allowed, blocked) => {
      const run = ofRun({ status });
      const work: Ticket['work'] = { kind: 'agent', runId: 'run', ...(allowed ? { allowed } : {}) };
      const ticket = at('A', { work, waitsFor: blocked ? ['B'] : [] });
      const { note, reasons, column } = reasonsOf(ticket, [at('B')], run);
      const why = status.state === 'failed' ? 'Run failed' : 'Cancelled by you';
      const shown = status.state === 'failed' || !allowed;
      expect(note).toBe(shown ? why : null);
      expect(reasons).toEqual([shown ? why : 'You allowed a new run', ...(blocked ? ['Waits for B'] : [])]);
      expect(column).toBe(blocked ? 'backlog' : 'ready');
      expect(needsYourPermission(ticket, run)).toBe(status.state === 'cancelled' && !allowed);
    }),
  );
});

it('names the blockers of this moment, and only a ticket closed as "Won\'t do" still blocks when it is done', () => {
  fc.assert(
    fc.property(fc.array(fc.record({ column: fc.constantFrom(...boardColumns), wontDo: fc.boolean() }), { maxLength: 4 }), (blockers) => {
      const others = blockers.map(({ column, wontDo }, index) =>
        at(`B${String(index)}`, { work: { kind: 'human', column, ...(wontDo ? { wontDo } : {}) } }),
      );
      const keys = others.filter((_, index) => blockers[index]?.column !== 'done' || blockers[index].wontDo).map(({ key }) => key);
      const { reasons } = reasonsOf(at('A', { waitsFor: others.map(({ id }) => id) }), others);
      expect(reasons).toEqual(keys.length > 0 ? [`Waits for ${keys.join(', ')}`] : []);
    }),
  );
});

it('tells what to do next with a ticket whose parts are all closed, and how a ticket was closed', () => {
  const done: Ticket['work'] = { kind: 'human', column: 'done' };
  const part = at('B', { parentId: 'A', work: done });
  expect(reasonsOf(at('A'), [part]).note).toBe('All parts done');
  expect(reasonsOf(at('A', { work: done }), [part])).toMatchObject({ note: null, reasons: ['Closed by you'] });
  expect(reasonsOf(at('A', { work: { ...done, wontDo: true } }))).toMatchObject({ note: "Won't do", reasons: ["Won't do"] });
});
