import { expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { withHistory, type TicketsAndRuns } from './ticketHistory';
import { newTicket } from './tickets';
import type { BoardColumn, Run, Ticket } from './types';

const AT = '2026-12-13 10:00';
const [seed] = PAST_RUNS as [Run, ...Run[]];
const at = (key: string, fields: Partial<Ticket> = {}) => newTicket({ id: key, key, boardId: 'board', title: key, ...fields });
const human = (column: BoardColumn): Ticket['work'] => ({ kind: 'human', column });
const run = (fields: Partial<Run>): Run => ({ ...seed, id: 'run', pr: null, stage: 'implement', planning: undefined, ...fields });
const agent: Ticket['work'] = { kind: 'agent', runId: 'run' };

function changesOf(before: Partial<TicketsAndRuns>, after: Partial<TicketsAndRuns>): Record<string, string> {
  const empty = { tickets: [], runs: [] };
  const first: TicketsAndRuns = { ...empty, ...before };
  const known = new Map(withHistory(empty, first, AT).map((ticket) => [ticket.id, ticket.history]));
  const second = { ...first, ...after };
  const recorded = withHistory(
    first,
    { ...second, tickets: second.tickets.map((item) => ({ ...item, history: known.get(item.id) ?? [] })) },
    AT,
  );
  return Object.fromEntries(
    recorded.flatMap(({ key, history = [] }) =>
      history.slice(known.get(key)?.length ?? 0).map(({ from, to, by, reason }) => [key, `${from ?? 'new'} > ${to}: ${reason} (${by})`]),
    ),
  );
}

it('starts the history of a new ticket, and adds nothing when no status changes', () => {
  const tickets = [at('A')];
  expect(changesOf({}, { tickets })).toEqual({ A: 'new > ready: Created (You)' });
  expect(changesOf({ tickets }, { tickets: [at('A', { title: 'Renamed' })] })).toEqual({});
});

it('says what you did, and gives every ticket that it frees an entry of its own', () => {
  const waiting = [at('B', { waitsFor: ['A'] }), at('C', { waitsFor: ['A'] })];
  const tickets = [at('A', { work: human('doing') }), ...waiting];
  expect(changesOf({ tickets }, { tickets: [at('A', { work: human('done') }), ...waiting] })).toEqual({
    A: 'doing > done: Closed by you (You)',
    B: 'backlog > ready: A done (Nightdokk)',
    C: 'backlog > ready: A done (Nightdokk)',
  });
  expect(changesOf({ tickets: [at('A'), at('B')] }, { tickets: [at('A'), at('B', { waitsFor: ['A'] })] })).toEqual({
    B: 'ready > backlog: Waits for A (Nightdokk)',
  });
  expect(changesOf({ tickets: [at('A'), at('B', { waitsFor: ['A'] })] }, { tickets: [at('A'), at('B')] })).toEqual({
    B: 'backlog > ready: Nothing blocks it now (Nightdokk)',
  });
});

it('says what happened to the run of an agent', () => {
  const tickets = [at('A', { work: agent })];
  const running = run({ status: { state: 'running' } });
  const change = (next: Partial<Run>, from = running) => changesOf({ tickets, runs: [from] }, { runs: [{ ...from, ...next }] }).A;
  expect(changesOf({ tickets: [at('A')], runs: [running] }, { tickets })).toEqual({ A: 'ready > doing: Run started (Agent)' });
  expect(change({ status: { state: 'cancelled' } })).toBe('doing > ready: Cancelled by you (You)');
  expect(change({ status: { state: 'failed' } })).toBe('doing > ready: Run failed (Agent)');
  expect(change({ stage: 'review' })).toBe('doing > review: Ready for review (Agent)');
  expect(change({ stage: 'implement' }, run({ status: { state: 'running' }, stage: 'review' }))).toBe(
    'review > doing: Run continued (Agent)',
  );
  const merged = PAST_RUNS.find(({ pr, status }) => pr?.state === 'merged' && status.state === 'completed');
  expect(change({ status: { state: 'completed' }, pr: merged?.pr ?? null })).toBe('doing > done: Merged (You)');
});

it('names the part that changed the status of its parent', () => {
  const [closed, open] = [at('P', { work: human('done') }), at('P')];
  const part = (key: string, column: BoardColumn) => at(key, { parentId: 'P', work: human(column) });
  const ofParent = (before: Ticket[], after: Ticket[]) => changesOf({ tickets: before }, { tickets: after }).P;
  expect(ofParent([open, part('A', 'ready')], [open, part('A', 'doing')])).toBe('ready > doing: A was started (Nightdokk)');
  expect(ofParent([open, part('A', 'doing')], [open, part('A', 'done')])).toBe('doing > review: All parts done (Nightdokk)');
  expect(ofParent([open, part('A', 'done')], [closed, part('A', 'done')])).toBe('review > done: Closed by you (You)');
  expect(ofParent([closed, part('A', 'done')], [open, part('A', 'done')])).toBe('done > review: Opened again (You)');
  expect(ofParent([closed, part('A', 'done')], [open, part('A', 'done'), part('B', 'ready')])).toBe(
    'done > doing: B was added (Nightdokk)',
  );
  expect(ofParent([closed, part('A', 'done')], [open, part('A', 'doing')])).toBe('done > doing: A is open again (Nightdokk)');
  expect(ofParent([open, part('A', 'done')], [open, at('A', { work: human('done') })])).toBe(
    'review > ready: It has no parts now (Nightdokk)',
  );
});

it('says that you unlinked a run, whatever status the ticket had before the run', () => {
  const [running, failed] = [run({ status: { state: 'running' } }), run({ status: { state: 'failed' } })];
  const unlinked = (runs: Run[], column: BoardColumn) =>
    changesOf({ tickets: [at('A', { work: agent })], runs }, { tickets: [at('A', { work: human(column) })] });
  expect(unlinked([running], 'done')).toEqual({ A: 'doing > done: Run unlinked (You)' });
  expect(unlinked([running], 'review')).toEqual({ A: 'doing > review: Run unlinked (You)' });
  expect(unlinked([running], 'ready')).toEqual({ A: 'doing > ready: Run unlinked (You)' });
  expect(unlinked([failed], 'doing')).toEqual({ A: 'ready > doing: Run unlinked (You)' });
});

it('says that you will not do a ticket, also when a stopped run stays linked to it', () => {
  const stopped = run({ status: { state: 'failed' } });
  const closed = at('A', { work: { kind: 'human', column: 'done', wontDo: true }, pastRunIds: ['run'] });
  expect(changesOf({ tickets: [at('A', { work: agent })], runs: [stopped] }, { tickets: [closed] })).toEqual({
    A: "ready > done: Won't do (You)",
  });
});
