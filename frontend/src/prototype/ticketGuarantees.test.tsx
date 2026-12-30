import { act, cleanup, render } from '@testing-library/react';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { canCancelRun } from '@/domain/runState';
import { runIdsOf, taskRun } from '@/domain/tasks';
import { groupParts, parentsOf } from '@/domain/tickets';
import { ticketBook } from '@/domain/ticketBook';
import { boardColumns, type BoardColumn, type BoardTask, type Run, type StatusChange } from '@/domain/types';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

const useStores = () => ({ ...useBoardsStore(), ...useRunsStore() });
type Stores = ReturnType<typeof useStores>;

function renderStores(): () => Stores {
  const current: { stores?: Stores } = {};
  function Probe() {
    current.stores = useStores();
    return null;
  }
  render(
    <PrototypeStoreProvider>
      <Probe />
    </PrototypeStoreProvider>,
  );
  return () => current.stores as Stores;
}

const pick = <T,>(items: readonly T[], index: number): T => items[index % items.length] as T;

type Action = (stores: Stores, task: BoardTask, other: BoardTask, choice: number) => void;

const ANY_TICKET = new Set(['move', 'wait', 'stopWaiting', 'putInside', 'takeOut', 'retype']);
const CAN_UNBLOCK = new Set(['stopWaiting', 'finishParts', 'putInside', 'takeOut']);

const runOf = ({ runs }: Stores, task: BoardTask): Run | undefined =>
  task.work.kind === 'agent' ? runs.find(({ id }) => task.work.kind === 'agent' && id === task.work.runId) : undefined;

const NEW_STORY = 'Only your tasks';

const storyOf = ({ stories }: Stores, choice: number): BoardTask =>
  (choice % 2 === 0 ? stories.find(({ title }) => title === NEW_STORY) : undefined) ?? pick(stories, choice);

const actions: Record<string, Action> = {
  move: ({ moveTask }, task, _, choice) => moveTask(task.id, pick(boardColumns, choice)),
  assign: ({ assignTask }, task, _, choice) => {
    if (task.work.kind !== 'agent') assignTask(task.id, choice % 2 === 0 ? 'agent' : 'you');
  },
  wait: ({ addTaskDependency }, task, other) => void addTaskDependency(task.id, other.key),
  stopWaiting: ({ removeTaskDependency }, task, _, choice) => {
    if (task.waitsFor.length > 0) removeTaskDependency(task.id, pick(task.waitsFor, choice));
  },
  cancel: (stores, task) => stores.cancelRun(runOf(stores, task)?.id ?? ''),
  reply: (stores, task) => stores.replyToRun(runOf(stores, task)?.id ?? '', 'A'),
  approvePlan: (stores, task) => stores.approvePlan(runOf(stores, task)?.id ?? ''),
  putInside: ({ putInside }, task, other, choice) =>
    void putInside(task.key, other.key, pick([undefined, 'move', 'cancel'] as const, choice)),
  takeOut: ({ takeOut }, task) => takeOut(task.id),
  finishParts: (stores, _, __, choice) => {
    const story = storyOf(stores, choice);
    for (const { id, parentId } of stores.tasks) if (parentId === story.id) stores.moveTask(id, 'done');
    stores.moveTask(story.id, 'done');
  },
  addPart: (stores, _, __, choice) => {
    const story = storyOf(stores, choice);
    if (story.work.kind !== 'agent') stores.addTask(story.id, 'New task');
  },
  retype: ({ setTicketType }, task, _, choice) => setTicketType(task.id, pick(['task', 'bug', 'story'] as const, choice)),
  merge: (stores, task) => stores.decidePr(runOf(stores, task)?.id ?? '', { kind: 'approved' }),
};

function ticketsInCircles(tickets: readonly BoardTask[]): string[] {
  const started = new Set<string>();
  const finished = new Set<string>();
  const parts = groupParts(tickets);
  let left = tickets;
  let found = 0;
  do {
    found = started.size + finished.size;
    for (const { id, parentId, waitsFor } of left) {
      if ((parentId === null || started.has(parentId)) && waitsFor.every((other) => finished.has(other))) started.add(id);
      if (started.has(id) && (parts.get(id) ?? []).every((part) => finished.has(part.id))) finished.add(id);
    }
    left = left.filter(({ id }) => !finished.has(id));
  } while (started.size + finished.size > found);
  return left.map(({ key }) => key);
}

function checkLinks({ tickets, boards }: Stores): void {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const projectOf = (ticket?: BoardTask) => boards.find(({ id }) => id === ticket?.boardId)?.projectId;
  expect(ticketsInCircles(tickets), 'these tickets wait for themselves').toEqual([]);
  for (const ticket of tickets) {
    const { key, parentId, boardId, waitsFor } = ticket;
    if (parentId !== null) expect(byId.get(parentId)?.boardId, `${key} is on another board than its parent`).toBe(boardId);
    for (const other of waitsFor) expect(projectOf(byId.get(other)), `${key} waits for another project`).toBe(projectOf(ticket));
  }
}

interface Seen {
  key: string;
  column: BoardColumn;
  parts: readonly BoardColumn[];
  blocked: boolean;
}

function statusOfParts(parts: readonly BoardColumn[]): BoardColumn {
  if (parts.some((column) => !['backlog', 'ready'].includes(column))) return 'doing';
  return parts.includes('ready') ? 'ready' : 'backlog';
}

function checkStatus({ key, column, parts, blocked }: Seen): void {
  if (parts.length > 0 && parts.every((part) => part === 'done')) {
    expect(['review', 'done'], `every part of ${key} is done`).toContain(column);
  } else if (parts.length > 0) {
    expect(column, `the parts of ${key} are in ${parts.join(', ')}`).toBe(statusOfParts(parts));
  } else if (column === 'ready' || column === 'backlog') {
    expect(column, `${key} is blocked: ${String(blocked)}`).toBe(blocked ? 'backlog' : 'ready');
  }
}

function checkRun(key: string, run: Run, column: BoardColumn): void {
  if (canCancelRun(run)) expect(['doing', 'review'], `${key} has an active run`).toContain(column);
  if (column === 'done') expect(run.pr?.state, `${key} is Done`).toBe('merged');
}

const checkedHistories = new WeakSet<readonly StatusChange[]>();

function checkHistory({ key, history = [] }: BoardTask, column: BoardColumn): void {
  expect(history.at(-1)?.to, `the history of ${key} ends in another status`).toBe(column);
  if (checkedHistories.has(history)) return;
  checkedHistories.add(history);
  expect(history.map(({ from }) => from)).toEqual([null, ...history.slice(0, -1).map(({ to }) => to)]);
  for (const { at, by, reason } of history) {
    expect(at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    expect(by, `${key} has a change without an author`).not.toBe('');
    expect(reason.trim(), `${key} has a change without a reason`).not.toBe('');
    expect(reason.trim()).not.toMatch(/^(was|is|done|can)\b|Waits for$/);
  }
}

function checkGuarantees(stores: Stores): void {
  const { tickets, runs } = stores;
  checkLinks(stores);
  const { columnOf } = ticketBook(tickets, runs);
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const partsById = groupParts(tickets);
  const open = new Set(tickets.filter((ticket) => columnOf(ticket) !== 'done').map(({ id }) => id));
  expect(new Set(tickets.map(({ id }) => id)).size, 'two tickets have one id').toBe(tickets.length);
  for (const ticket of tickets) {
    const { key } = ticket;
    const column = columnOf(ticket);
    const parts = partsById.get(ticket.id) ?? [];
    checkStatus({
      key,
      column,
      parts: parts.map(columnOf),
      blocked: [ticket, ...parentsOf(ticket, byId)].some(({ waitsFor }) => waitsFor.some((id) => open.has(id))),
    });
    checkHistory(ticket, column);
    const run = taskRun(ticket, runsById);
    if (run) checkRun(key, run, column);
    if (run && canCancelRun(run)) expect(parts.length, `${key} has parts and an active run`).toBe(0);
  }
}

it('keeps the guarantees of tickets after any sequence of actions', () => {
  const step = fc.record({ name: fc.constantFrom(...Object.keys(actions)), task: fc.nat(), other: fc.nat(), choice: fc.nat() });
  fc.assert(
    fc.property(fc.array(step, { minLength: 1, maxLength: 25 }), (steps) => {
      const stores = renderStores();
      try {
        act(() => void stores().addStory('brd-1', NEW_STORY));
        checkGuarantees(stores());
        for (const { name, task, other, choice } of steps) {
          const { tickets, tasks } = stores();
          const before = pick(ANY_TICKET.has(name) ? tickets : tasks, task);
          const wasWaiting = boardColumnOf(stores(), before) === 'backlog';
          act(() => actions[name]?.(stores(), before, pick(name === 'wait' || name === 'putInside' ? tickets : tasks, other), choice));
          checkGuarantees(stores());
          const linked = stores().tickets.flatMap(runIdsOf);
          expect(linked, `${name} on ${before.key} lost a run`).toEqual(expect.arrayContaining(tickets.flatMap(runIdsOf)));
          const after = stores().tickets.find(({ id }) => id === before.id) as BoardTask;
          if (wasWaiting && !CAN_UNBLOCK.has(name)) expect(boardColumnOf(stores(), after), `${name} started ${before.key}`).toBe('backlog');
        }
      } finally {
        cleanup();
      }
    }),
    { numRuns: 60 },
  );
});

function boardColumnOf({ tickets, runs }: Stores, ticket: BoardTask) {
  return ticketBook(tickets, runs).columnOf(ticket);
}
