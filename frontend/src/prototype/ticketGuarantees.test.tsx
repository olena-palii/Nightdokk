import { act, cleanup, render } from '@testing-library/react';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { canCancelRun } from '@/domain/runState';
import { isStartColumn, runIdsOf, taskRun } from '@/domain/tasks';
import { groupParts, isWontDo, parentsOf } from '@/domain/tickets';
import { statusReasons } from '@/domain/statusReason';
import { ticketBook, type TicketBook } from '@/domain/ticketBook';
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

const ANY_TICKET = new Set(['move', 'wait', 'stopWaiting', 'putInside', 'takeOut', 'retype', 'wontDo']);
const CAN_UNBLOCK = new Set(['stopWaiting', 'finishParts', 'putInside', 'takeOut', 'wontDo']);
const CAN_ADD_PART = new Set(['splitTask', 'addPart']);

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
  addPart: (stores, _, __, choice) => void stores.addTask(storyOf(stores, choice).id, 'New task'),
  splitTask: ({ addTask }, task, _, choice) => void addTask(task.id, 'New part', pick([undefined, 'move', 'cancel'] as const, choice)),
  retype: ({ setTicketType }, task, _, choice) => setTicketType(task.id, pick(['task', 'bug', 'story'] as const, choice)),
  wontDo: ({ closeAsWontDo }, task) => closeAsWontDo(task.id),
  allowRun: ({ allowRun }, task) => allowRun(task.id),
  link: (stores, task, _, choice) => {
    const book = ticketBook(stores.tickets, stores.runs);
    const linked = new Set(stores.tickets.flatMap(runIdsOf));
    const projectId = stores.boards.find(({ id }) => id === task.boardId)?.projectId;
    const free = stores.runs.filter((run) => run.projectId === projectId && !linked.has(run.id));
    if (free.length > 0 && book.canTakeRun(task) && book.columnOf(task) !== 'backlog') stores.setRunTask(pick(free, choice).id, task.id);
  },
  unlink: ({ setRunTask }, task, _, choice) => {
    const linked = runIdsOf(task);
    if (linked.length > 0) setRunTask(pick(linked, choice), null);
  },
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

function must(holds: boolean, broken: string): void {
  if (!holds) throw new Error(broken);
}

function checkLinks({ tickets, boards }: Stores): void {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const projectOf = (ticket?: BoardTask) => boards.find(({ id }) => id === ticket?.boardId)?.projectId;
  const circle = ticketsInCircles(tickets);
  must(circle.length === 0, `${circle.join(', ')} wait for themselves`);
  for (const ticket of tickets) {
    const { key, parentId, boardId, waitsFor } = ticket;
    must(parentId === null || byId.get(parentId)?.boardId === boardId, `${key} is on another board than its parent`);
    for (const other of waitsFor) must(projectOf(byId.get(other)) === projectOf(ticket), `${key} waits for another project`);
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
    must(['review', 'done'].includes(column), `every part of ${key} is done, and it is in ${column}`);
  } else if (parts.length > 0) {
    must(column === statusOfParts(parts), `the parts of ${key} are in ${parts.join(', ')}, and it is in ${column}`);
  } else if (column === 'ready' || column === 'backlog') {
    must(column === (blocked ? 'backlog' : 'ready'), `${key} is in ${column}, blocked: ${String(blocked)}`);
  }
}

function checkRun(key: string, run: Run, column: BoardColumn): void {
  must(!canCancelRun(run) || ['doing', 'review'].includes(column), `${key} has an active run and is in ${column}`);
  must(column !== 'done' || run.pr?.state === 'merged', `${key} is Done, and its pull request is not merged`);
}

const checkedHistories = new WeakSet<readonly StatusChange[]>();

function checkHistory({ key, history = [] }: BoardTask, column: BoardColumn): void {
  must(history.at(-1)?.to === column, `the history of ${key} does not end in ${column}`);
  if (checkedHistories.has(history)) return;
  checkedHistories.add(history);
  expect(history.map(({ from }) => from)).toEqual([null, ...history.slice(0, -1).map(({ to }) => to)]);
  for (const { at, by, reason } of history) {
    expect(at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d\.\d{3})?$/);
    expect(by, `${key} has a change without an author`).not.toBe('');
    expect(reason.trim(), `${key} has a change without a reason`).not.toBe('');
    expect(reason.trim()).not.toMatch(/^(was|is|done|can)\b|Waits for$/);
  }
}

function checkDoneReason({ key, history }: BoardTask, reason: string): void {
  const recorded = history?.at(-1)?.reason ?? '';
  must(['Merged', 'Closed by you', "Won't do"].includes(reason), `${key} is done because "${reason}"`);
  must(reason === recorded, `${key} is done because "${reason}", and its history says "${recorded}"`);
}

function checkReasons(ticket: BoardTask, run: Run | null, book: TicketBook): void {
  const { key } = ticket;
  const column = book.columnOf(ticket);
  const reasons = statusReasons(ticket, run, book);
  const blockers = column === 'done' ? [] : book.blockersOf(ticket).map((blocker) => blocker.key);
  const shown = `${key} is in ${column} because "${reasons.join('. ')}"`;
  const waits = reasons.filter((reason) => reason.startsWith('Waits for')).join();
  must(reasons.length > 0, `${key} has no reason`);
  must(waits === (blockers.length > 0 ? `Waits for ${blockers.join(', ')}` : ''), `${shown}, and its blockers are ${blockers.join(', ')}`);
  if (column === 'done') checkDoneReason(ticket, reasons.join());
  must(!reasons.includes('Merged') || (run ? run.pr?.state === 'merged' : column === 'done'), shown);
  must(isStartColumn(column) || !['Run failed', 'Cancelled by you'].some((reason) => reasons.includes(reason)), shown);
}

function checkProgress({ tickets, boards }: Stores, { columnOf, blockersOf }: TicketBook): void {
  const projectOf = new Map(boards.map(({ id, projectId }) => [id, projectId]));
  for (const projectId of new Set(projectOf.values())) {
    const open = tickets.filter((ticket) => projectOf.get(ticket.boardId) === projectId && columnOf(ticket) !== 'done');
    const moves = open.some((ticket) => columnOf(ticket) !== 'backlog' || blockersOf(ticket).some(isWontDo));
    must(open.length === 0 || moves, `nothing in ${projectId} can start, and nothing waits for a decision`);
  }
}

function checkGuarantees(stores: Stores): void {
  const { tickets, runs } = stores;
  checkLinks(stores);
  const book = ticketBook(tickets, runs);
  const { columnOf } = book;
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const partsById = groupParts(tickets);
  const blocking = new Set(tickets.filter((ticket) => columnOf(ticket) !== 'done' || isWontDo(ticket)).map(({ id }) => id));
  must(byId.size === tickets.length, 'two tickets have one id');
  checkProgress(stores, book);
  for (const ticket of tickets) {
    const { key } = ticket;
    const column = columnOf(ticket);
    const parts = partsById.get(ticket.id) ?? [];
    checkStatus({
      key,
      column,
      parts: parts.map(columnOf),
      blocked: [ticket, ...parentsOf(ticket, byId)].some(({ waitsFor }) => waitsFor.some((id) => blocking.has(id))),
    });
    checkHistory(ticket, column);
    const run = taskRun(ticket, runsById);
    checkReasons(ticket, run, book);
    if (run) checkRun(key, run, column);
    must(!run || !canCancelRun(run) || parts.length === 0, `${key} has parts and an active run`);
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
          const wasBlocked = waitsForBlockers(stores(), before);
          act(() => actions[name]?.(stores(), before, pick(name === 'wait' || name === 'putInside' ? tickets : tasks, other), choice));
          checkGuarantees(stores());
          const linked = stores().tickets.flatMap(runIdsOf);
          if (name !== 'unlink')
            expect(linked, `${name} on ${before.key} lost a run`).toEqual(expect.arrayContaining(tickets.flatMap(runIdsOf)));
          const after = stores().tickets.find(({ id }) => id === before.id) as BoardTask;
          if (mustStillWait(name, wasWaiting, wasBlocked))
            expect(boardColumnOf(stores(), after), `${name} started ${before.key}`).toBe('backlog');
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

function mustStillWait(name: string, wasWaiting: boolean, wasBlocked: boolean) {
  if (CAN_UNBLOCK.has(name)) return false;
  return wasBlocked || (wasWaiting && !CAN_ADD_PART.has(name));
}

function waitsForBlockers(stores: Stores, ticket: BoardTask) {
  const { blockersOf } = ticketBook(stores.tickets, stores.runs);
  return boardColumnOf(stores, ticket) === 'backlog' && blockersOf(ticket).length > 0;
}
