import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { ticketBook } from '@/domain/ticketBook';
import { newTicket } from '@/domain/tickets';
import { TODAY } from '@/domain/today';
import type { Run, Ticket } from '@/domain/types';
import { homeLists, type ManagerTasks, type NeedsYouItem } from './homeLists';
import type { Manager } from '@/domain/managers';

const ticket = (id: string, column: 'doing' | 'done', fields: Partial<Ticket> = {}) =>
  newTicket({ id, key: id, boardId: 'board', title: id, work: { kind: 'human', column }, ...fields });
const doneAt = (times: number) =>
  Array.from({ length: times }, () => ({ at: `${TODAY} 10:00`, from: 'doing' as const, to: 'done' as const, by: 'you', reason: '' }));

const [pastRun] = PAST_RUNS as [Run, ...Run[]];

const lead: Manager = {
  id: 'lead',
  name: 'Lead',
  emoji: '🧭',
  lead: true,
  projectId: 'project',
  boardId: null,
  goal: '',
  profile: 'Feature lead',
  overrides: {},
  approver: 'auto',
  criteria: [],
  outOfScope: [],
  regularWork: [],
  log: [],
  proofs: [],
  questions: [],
};

const lists = (tickets: readonly Ticket[], seenDone: ReadonlySet<string> = new Set(), runs: readonly Run[] = []) =>
  homeLists({
    boards: [{ id: 'board', key: 'B', projectId: 'project', name: 'Board' }],
    tickets,
    runs,
    managers: [],
    lead,
    book: ticketBook(tickets, runs),
    seenDone,
  });

const titles = (groups: readonly ManagerTasks[]) => groups.flatMap(({ tasks }) => tasks.map(({ title }) => title));
const waiting = (items: readonly NeedsYouItem[]) => items.map(({ title }) => title);

const agentTask = ticket('Task', 'doing', { work: { kind: 'agent', runId: 'run' } });
const waitingRun: Run = {
  ...pastRun,
  id: 'run',
  status: { state: 'completed' },
  archived: undefined,
  pr: {
    number: 1,
    title: 'Task',
    state: 'open',
    checks: { passed: 1, failed: 0, pending: 0 },
    review: 'awaiting_you',
    conflict: false,
    unresolvedComments: 0,
    unavailableReason: null,
  },
};

const mergedRun: Run = { ...waitingRun, pr: waitingRun.pr && { ...waitingRun.pr, state: 'merged', review: 'approved' } };

const runOf = (id: string, state: 'running' | 'queued' | 'failed'): Run => ({ ...waitingRun, id, status: { state }, pr: null });
const taskOf = (title: string, runId: string) => ticket(title, 'doing', { work: { kind: 'agent', runId } });

describe('the lists of Home', () => {
  it('puts failed runs last in Working, after running and queued ones, each with the icon of its state', () => {
    const tickets = [taskOf('Failed', 'f'), taskOf('Queued', 'q'), taskOf('Running', 'r')];
    const { working } = lists(tickets, new Set(), [runOf('f', 'failed'), runOf('q', 'queued'), runOf('r', 'running')]);
    expect(working.flatMap(({ tasks }) => tasks.map(({ title, standing, signal }) => [title, standing, signal.label]))).toEqual([
      ['Running', 'running', 'Working'],
      ['Queued', 'queued', 'Queued'],
      ['Failed', 'failed', 'Failed'],
    ]);
  });

  it('asks you to approve only finished work that has a report', () => {
    const { needsYou, working } = lists([agentTask], new Set(), [waitingRun]);
    expect(needsYou.map(({ title, kind, target }) => [title, kind, target])).toEqual([
      ['Task', 'result', { kind: 'report', runId: 'run' }],
    ]);
    expect(titles(working)).toEqual([]);
  });

  it('keeps out of Working what asks you and what you do yourself, and counts checks as running', () => {
    const own = ticket('Own', 'doing', { work: { kind: 'human', column: 'doing' } });
    const asks: Run = { ...runOf('a', 'running'), status: { state: 'waiting_input', reason: 'question' } };
    const checked: Run = { ...waitingRun, id: 'c', pr: waitingRun.pr && { ...waitingRun.pr, review: 'none' } };
    const paused: Run = { ...runOf('p', 'running'), status: { state: 'paused_limit', resumeAt: `${TODAY} 12:00` } };
    const tickets = [own, taskOf('Asks', 'a'), taskOf('Paused', 'p'), taskOf('Checked', 'c')];
    const { working } = lists(tickets, new Set(), [asks, checked, paused]);
    expect(working.flatMap(({ tasks }) => tasks.map(({ title, standing, signal }) => [title, standing, signal.label]))).toEqual([
      ['Checked', 'running', 'Working'],
      ['Paused', 'paused', 'Paused'],
    ]);
  });

  it('leaves a ticket with parts to its parts, and shows a finished part with its report', () => {
    const parent = ticket('Parent', 'doing');
    const part = ticket('Part', 'done', { parentId: 'Parent', history: doneAt(1), work: { kind: 'agent', runId: 'run' } });
    const { needsYou, working, done } = lists([parent, part], new Set(), [mergedRun]);
    expect(waiting(needsYou)).toEqual([]);
    expect(titles(working)).toEqual([]);
    expect(titles(done)).toEqual(['Part']);
  });

  it('leaves out a task whose run is archived', () => {
    expect(waiting(lists([agentTask], new Set(), [waitingRun]).needsYou)).toEqual(['Task']);
    const archived = lists([agentTask], new Set(), [{ ...waitingRun, archived: true }]);
    expect(waiting(archived.needsYou)).toEqual([]);
    expect(titles(archived.working)).toEqual([]);
  });

  it('shows a task again when it is finished again after Got it', () => {
    const finished = (times: number, seen?: ReadonlySet<string>) =>
      lists([{ ...agentTask, history: doneAt(times) }], seen, [mergedRun]).done;
    const seen = new Set(finished(1).flatMap(({ tasks }) => tasks.map(({ id }) => id)));
    expect(titles(finished(1, seen))).toEqual([]);
    expect(titles(finished(2, seen))).toEqual(['Task']);
  });
});

it('puts the runs that a manager still checks last in Needs you', () => {
  const tickets = ['checked', 'ready'].map((id) => ticket(id, 'doing', { work: { kind: 'agent', runId: id } }));
  const runs: Run[] = [
    { ...waitingRun, id: 'checked', managerChecking: true },
    { ...waitingRun, id: 'ready' },
  ];
  expect(waiting(lists(tickets, new Set(), runs).needsYou)).toEqual(['ready', 'checked']);
});
