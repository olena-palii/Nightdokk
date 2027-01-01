import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { ticketBook } from '@/domain/ticketBook';
import { newTicket } from '@/domain/tickets';
import { TODAY } from '@/domain/today';
import type { Run, Ticket } from '@/domain/types';
import { homeLists } from './homeLists';

const ticket = (id: string, column: 'doing' | 'done', fields: Partial<Ticket> = {}) =>
  newTicket({ id, key: id, boardId: 'board', title: id, work: { kind: 'human', column }, ...fields });
const doneAt = (times: number) =>
  Array.from({ length: times }, () => ({ at: `${TODAY} 10:00`, from: 'doing' as const, to: 'done' as const, by: 'you', reason: '' }));

const [pastRun] = PAST_RUNS as [Run, ...Run[]];

const lists = (tickets: readonly Ticket[], seenDone: ReadonlySet<string> = new Set(), runs: readonly Run[] = []) =>
  homeLists('project', {
    boards: [{ id: 'board', key: 'B', projectId: 'project', name: 'Board' }],
    tickets,
    runs,
    managers: [],
    book: ticketBook(tickets, runs),
    seenDone,
  });

const titles = (items: readonly { title: string }[]) => items.map(({ title }) => title);

describe('the lists of Home', () => {
  it('asks you to review a ticket whose parts are all done', () => {
    const parent = ticket('Parent', 'doing');
    const part = ticket('Part', 'done', { parentId: 'Parent', history: doneAt(1) });
    const { needsYou, working, done } = lists([parent, part]);
    expect(titles(needsYou)).toEqual(['Parent']);
    expect(titles(working)).toEqual([]);
    expect(titles(done)).toEqual(['Part']);
  });

  it('leaves out a task whose run is archived', () => {
    const task = ticket('Task', 'doing', { work: { kind: 'agent', runId: 'run' } });
    const run: Run = { ...pastRun, id: 'run', status: { state: 'completed' }, pr: null, archived: undefined };
    expect(titles(lists([task], new Set(), [run]).needsYou)).toEqual(['Task']);
    const archived = lists([task], new Set(), [{ ...run, archived: true }]);
    expect(titles([...archived.needsYou, ...archived.working])).toEqual([]);
  });

  it('shows a task again when it is finished again after Got it', () => {
    const first = lists([ticket('Task', 'done', { history: doneAt(1) })]);
    const seen = new Set(first.done.map(({ id }) => id));
    expect(titles(lists([ticket('Task', 'done', { history: doneAt(1) })], seen).done)).toEqual([]);
    expect(titles(lists([ticket('Task', 'done', { history: doneAt(2) })], seen).done)).toEqual(['Task']);
  });
});
