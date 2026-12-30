import { useCallback, useMemo, useState } from 'react';
import { runColumn, runIdsOf, withoutAgent } from '@/domain/tasks';
import { ticketBook, withStatusFromParts } from '@/domain/ticketBook';
import { findByKey } from '@/domain/keys';
import { newId } from '@/domain/newId';
import { dependencyRefusal } from '@/domain/dependencies';
import { addToListOf, removeFromListOf, patchById, updateById } from '@/domain/lists';
import { isTask, newTicket } from '@/domain/tickets';
import { withHistory, type TicketsAndRuns } from '@/domain/ticketHistory';
import { NOW, TODAY } from '@/domain/today';
import { withMockHistory } from '@/mocks/ticketHistory';
import { INITIAL_BOARDS, INITIAL_TICKETS } from '@/mocks/mockData';
import type { Priority } from '@/domain/priority';
import { type Board, type BoardColumn, type BoardTask, type Run, type Ticket, type TaskAssignee, type TaskWork } from '@/domain/types';
import type { BoardsStore } from '@/store/boards';
import type { Setter } from './setter';
import { useTickets } from './tickets';
import { useProjectOfTask } from './useProjectOfTask';

interface BoardSources {
  runs: readonly Run[];
  boards: readonly Board[];
  tickets: readonly Ticket[];
  nextKey: (projectId: string) => string;
  setBoards: Setter<Board[]>;
  setTickets: Setter<Ticket[]>;
}

function useBoardActions({ runs, boards, tickets, nextKey, setBoards, setTickets }: BoardSources) {
  const projectOfBoard = useCallback(
    (boardId: string): string => {
      const board = boards.find((item) => item.id === boardId);
      if (!board) throw new Error(`Unknown board ${boardId}`);
      return board.projectId;
    },
    [boards],
  );

  const addBoard = useCallback(
    (projectId: string, name: string): string => {
      const trimmed = name.trim();
      const id = `brd-${String(Date.now())}`;
      if (!trimmed) return id;
      const key = nextKey(projectId);
      setBoards((previous) => [...previous, { id, key, projectId, name: trimmed }]);
      return id;
    },
    [nextKey, setBoards],
  );

  const archiveBoard = useCallback(
    (boardId: string) => setBoards((previous) => patchById(previous, boardId, { archived: true })),
    [setBoards],
  );

  const unarchiveBoard = useCallback(
    (boardId: string) => setBoards((previous) => patchById(previous, boardId, { archived: false })),
    [setBoards],
  );

  const addStory = useCallback(
    (boardId: string, title: string, firstTask?: string): string => {
      const trimmed = title.trim();
      const id = `st-${newId()}`;
      if (!trimmed) return id;
      const projectId = projectOfBoard(boardId);
      const story = newTicket({ id, key: nextKey(projectId), boardId, title: trimmed, type: 'story' });
      const parts = firstTask
        ? [newTicket({ id: `tsk-${newId()}`, key: nextKey(projectId), boardId, parentId: id, title: firstTask })]
        : [];
      setTickets((previous) => [...previous, story, ...parts]);
      return id;
    },
    [nextKey, projectOfBoard, setTickets],
  );

  const moveTask = useCallback(
    (taskId: string, column: BoardColumn) =>
      setTickets((previous) => {
        const task = previous.find(({ id }) => id === taskId);
        const { columnOf, moveRefusal } = ticketBook(previous, runs);
        if (!task || columnOf(task) === column || moveRefusal(task, column) !== null) return previous;
        return updateById(previous, taskId, (ticket) => withoutAgent(ticket, { kind: 'human', column }));
      }),
    [runs, setTickets],
  );

  const closeAsWontDo = useCallback(
    (id: string) =>
      setTickets((previous) => {
        const ticket = previous.find((item) => item.id === id);
        if (!ticket || ticketBook(previous, runs).wontDoRefusal(ticket) !== null) return previous;
        return updateById(previous, id, (item) => withoutAgent(item, { kind: 'human', column: 'done', wontDo: true }));
      }),
    [runs, setTickets],
  );

  const setTaskPriority = useCallback(
    (taskId: string, priority: Priority | null) => setTickets((previous) => patchById(previous, taskId, { priority })),
    [setTickets],
  );

  const addTask = useCallback(
    (parentId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const parent = tickets.find((ticket) => ticket.id === parentId);
      if (!parent) throw new Error(`Unknown ticket ${parentId}`);
      const refusal = ticketBook(tickets, runs).splitRefusal(parent);
      if (refusal) throw new Error(refusal);
      const { boardId } = parent;
      const key = nextKey(projectOfBoard(boardId));
      const id = `tsk-${newId()}`;
      setTickets((previous) => [...previous, newTicket({ id, key, boardId, parentId, title: trimmed })]);
    },
    [nextKey, projectOfBoard, runs, setTickets, tickets],
  );

  return useMemo(
    () => ({ addBoard, archiveBoard, unarchiveBoard, addStory, moveTask, closeAsWontDo, addTask, setTaskPriority }),
    [addBoard, archiveBoard, unarchiveBoard, addStory, moveTask, closeAsWontDo, addTask, setTaskPriority],
  );
}

interface DependencySources {
  boards: readonly Board[];
  tickets: readonly Ticket[];
  setTickets: Setter<Ticket[]>;
}

function useTaskDependencies({ boards, tickets, setTickets }: DependencySources) {
  const projectOfTask = useProjectOfTask(boards);

  const addTaskDependency = useCallback(
    (taskId: string, dependencyKey: string): string | null => {
      const dependency = findByKey(tickets, dependencyKey);
      if (!dependency) return `No ticket has the key ${dependencyKey.trim().toUpperCase()}.`;
      const refusal = dependencyRefusal(tickets, projectOfTask, taskId, dependency.id);
      if (refusal) return refusal;
      setTickets((previous) => addToListOf(previous, taskId, 'waitsFor', dependency.id));
      return null;
    },
    [projectOfTask, setTickets, tickets],
  );

  const removeTaskDependency = useCallback(
    (taskId: string, dependencyId: string) => setTickets((previous) => removeFromListOf(previous, taskId, 'waitsFor', dependencyId)),
    [setTickets],
  );

  return useMemo(() => ({ addTaskDependency, removeTaskDependency }), [addTaskDependency, removeTaskDependency]);
}

interface WorkSources {
  runs: readonly Run[];
  boards: readonly Board[];
  setTickets: Setter<Ticket[]>;
}

function refuseAgent(target: BoardTask, tasks: readonly BoardTask[], runs: readonly Run[]): void {
  const { columnOf, isDone, partsOf } = ticketBook(tasks, runs);
  if (isDone(target)) throw new Error(`${target.key} is done, and only an open ticket can have an agent`);
  if (partsOf(target).length > 0) throw new Error(`${target.key} has parts, and only they can have an agent`);
  if (columnOf(target) === 'backlog') throw new Error(`${target.key} still waits for other tasks`);
}

function unlinkedFrom(task: Ticket, run: Run): Ticket {
  const { work } = task;
  if (work.kind !== 'agent' || work.runId !== run.id) return { ...task, pastRunIds: task.pastRunIds?.filter((id) => id !== run.id) };
  return { ...task, work: work.previousWork ?? { kind: 'human', column: runColumn(run) } };
}

function useTaskWork({ runs, boards, setTickets }: WorkSources) {
  const setTaskWork = useCallback(
    (taskId: string, work: TaskWork) => setTickets((previous) => updateById(previous, taskId, (ticket) => withoutAgent(ticket, work))),
    [setTickets],
  );

  const setRunTask = useCallback(
    (runId: string, taskId: string | null) => {
      const run = runs.find((item) => item.id === runId);
      if (!run) throw new Error(`Unknown run ${runId}`);
      setTickets((previous) => {
        const linked = previous.find((task) => runIdsOf(task).includes(runId));
        if (taskId === null) {
          if (!linked) throw new Error(`No task linked to ${runId}`);
          return updateById(previous, linked.id, (task) => unlinkedFrom(task, run));
        }

        const target = previous.find((item) => item.id === taskId);
        const board = boards.find((item) => item.id === target?.boardId);
        if (linked || !target || target.work.kind === 'agent' || board?.projectId !== run.projectId) {
          throw new Error(`Cannot link task ${taskId} to run ${runId}`);
        }
        refuseAgent(target, previous, runs);
        const work: TaskWork = { kind: 'agent', runId, previousWork: target.work };
        return previous.map((task) => (task === target ? { ...task, work } : task));
      });
    },
    [boards, runs, setTickets],
  );

  const assignTask = useCallback(
    (taskId: string, assignee: TaskAssignee) =>
      setTaskWork(taskId, assignee === 'agent' ? { kind: 'to_start' } : { kind: 'human', column: 'backlog' }),
    [setTaskWork],
  );

  return useMemo(() => ({ setRunTask, assignTask }), [setRunTask, assignTask]);
}

function initialTickets(runs: readonly Run[]): TicketsAndRuns {
  const runIds = new Set(runs.map(({ id }) => id));
  const tickets = INITIAL_TICKETS.map((ticket): Ticket => {
    const { work } = ticket;
    return work.kind !== 'agent' || runIds.has(work.runId) ? ticket : { ...ticket, work: { kind: 'human', column: 'ready' } };
  });
  return { tickets: withMockHistory({ tickets, runs }), runs };
}

function useRecordedTickets(runs: readonly Run[]): [Ticket[], Setter<Ticket[]>] {
  const [recorded, setRecorded] = useState(() => initialTickets(runs));
  const [tickets, setTickets] = useState<readonly Ticket[]>(recorded.tickets);
  if (tickets !== recorded.tickets || runs !== recorded.runs) {
    const next = withHistory(recorded, { tickets: withStatusFromParts(tickets, runs), runs }, `${TODAY} ${NOW}`);
    setTickets(next);
    setRecorded({ tickets: next, runs });
  }
  return [tickets as Ticket[], setTickets as Setter<Ticket[]>];
}

export function useMockBoards({
  runs,
  cancelRun,
  nextKey,
}: Pick<WorkSources, 'runs'> & { cancelRun: (runId: string) => void; nextKey: (projectId: string) => string }) {
  const [boards, setBoards] = useState<Board[]>(INITIAL_BOARDS);
  const [tickets, setTickets] = useRecordedTickets(runs);
  const stories = useMemo(() => tickets.filter((ticket) => !isTask(ticket)), [tickets]);
  const tasks = useMemo(() => tickets.filter(isTask), [tickets]);
  const actions = useBoardActions({ runs, boards, tickets, nextKey, setBoards, setTickets });
  const dependencies = useTaskDependencies({ boards, tickets, setTickets });
  const work = useTaskWork({ runs, boards, setTickets });
  const details = useTickets({ runs, cancelRun, boards, tickets, setTickets });
  const store = useMemo<BoardsStore>(
    () => ({ boards, tickets, stories, tasks, ...actions, ...dependencies, ...work, ...details }),
    [boards, tickets, stories, tasks, actions, dependencies, work, details],
  );
  return { store, setBoards, setTickets };
}
