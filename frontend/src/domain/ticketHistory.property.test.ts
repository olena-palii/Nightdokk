import fc from 'fast-check';
import { expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { ticketBook } from './ticketBook';
import { withHistory, type TicketsAndRuns } from './ticketHistory';
import { newTicket } from './tickets';
import type { BoardColumn, Run, RunStatus, StatusChange, Ticket } from './types';

const [seed] = PAST_RUNS as [Run, ...Run[]];
const IDS = ['A', 'B', 'C', 'D', 'E'];

const runStatus = fc.constantFrom<RunStatus>({ state: 'running' }, { state: 'completed' }, { state: 'failed' }, { state: 'cancelled' });
const plan = fc.record({
  column: fc.constantFrom('ready' as const, 'doing' as const, 'review' as const, 'done' as const),
  parent: fc.option(fc.nat()),
  waitsFor: fc.option(fc.nat()),
  hasRun: fc.boolean(),
  runStatus,
  runStage: fc.constantFrom('implement' as const, 'review' as const),
});

const state = fc.array(plan, { minLength: 1, maxLength: IDS.length }).map((plans): TicketsAndRuns => {
  const earlier = (choice: number | null, index: number) => (choice === null || index === 0 ? null : (IDS[choice % index] ?? null));
  const parentIds = new Set(plans.map(({ parent }, index) => earlier(parent, index)));
  const tickets = plans.map(({ column, parent, waitsFor, hasRun }, index): Ticket => {
    const id = IDS[index] ?? '';
    const parentId = earlier(parent, index);
    const dependency = parentId === null ? earlier(waitsFor, index) : null;
    return newTicket({
      id,
      key: id,
      boardId: 'board',
      title: id,
      parentId,
      waitsFor: dependency === null ? [] : [dependency],
      work: hasRun && !parentIds.has(id) ? { kind: 'agent', runId: id } : { kind: 'human', column },
    });
  });
  const runs = plans.map(({ runStatus: status, runStage }, index): Run => ({
    ...seed,
    id: IDS[index] ?? '',
    status,
    stage: runStage,
    planning: undefined,
  }));
  return { tickets, runs };
});

interface Expected {
  before: readonly StatusChange[];
  column: BoardColumn;
  at: string;
}

function checkEntries({ id, history = [] }: Ticket, { before, column, at }: Expected): void {
  const last = before.at(-1)?.to ?? null;
  const added = history.slice(before.length);
  expect(history.slice(0, before.length)).toEqual(before);
  expect(history.at(-1)?.to).toBe(column);
  expect(added.map(({ at: time, from }) => ({ time, from }))).toEqual(last === column ? [] : [{ time: at, from: last }]);
  for (const { by, reason } of added) {
    expect(by).not.toBe('');
    expect(reason, `the reason of ${id} names no ticket`).not.toMatch(/^( |$)|Waits for $/);
  }
}

it('explains every change of a status once, and never touches the entries before it', () => {
  fc.assert(
    fc.property(fc.array(state, { minLength: 1, maxLength: 5 }), (states) => {
      let recorded: TicketsAndRuns = { tickets: [], runs: [] };
      for (const [index, { tickets, runs }] of states.entries()) {
        const at = `2026-12-13 10:0${String(index)}`;
        const known = new Map(recorded.tickets.map(({ id, history }) => [id, history]));
        const next = { tickets: tickets.map((ticket) => ({ ...ticket, history: known.get(ticket.id) })), runs };
        const result = withHistory(recorded, next, at);
        const { columnOf } = ticketBook(tickets, runs);
        result.forEach((ticket, place) => {
          checkEntries(ticket, { before: known.get(ticket.id) ?? [], column: columnOf(tickets[place] as Ticket), at });
        });
        expect(withHistory({ tickets: result, runs }, { tickets: result, runs }, at)).toEqual(result);
        recorded = { tickets: result, runs };
      }
    }),
  );
});
