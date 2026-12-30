import { useCallback, useMemo, useState } from 'react';
import { boardColumn, moveRefusal, runColumn } from '@/domain/tasks';
import { findByKey } from '@/domain/keys';
import { dependencyRefusal } from '@/domain/dependencies';
import { addToListOf, removeFromListOf, patchById } from '@/domain/lists';
import { INITIAL_BOARDS, INITIAL_STORIES, INITIAL_TASKS } from '@/mocks/mockData';
import type { Priority } from '@/domain/priority';
import { type Board, type BoardColumn, type BoardTask, type Run, type Story, type TaskAssignee, type TaskWork } from '@/domain/types';
import type { BoardsStore } from '@/store/boards';
import type { Setter } from './setter';
import { useTickets } from './tickets';
import { useProjectOfTask } from './useProjectOfTask';

interface BoardSources {
  runs: readonly Run[];
  boards: readonly Board[];
  stories: readonly Story[];
  nextKey: (projectId: string) => string;
  setBoards: Setter<Board[]>;
  setStories: Setter<Story[]>;
  setTasks: Setter<BoardTask[]>;
}

function useBoardActions({ runs, boards, stories, nextKey, setBoards, setStories, setTasks }: BoardSources) {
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
    (boardId: string, title: string): string => {
      const trimmed = title.trim();
      const id = `st-${String(Date.now())}`;
      if (!trimmed) return id;
      const key = nextKey(projectOfBoard(boardId));
      setStories((previous) => [...previous, { id, key, boardId, title: trimmed }]);
      return id;
    },
    [nextKey, projectOfBoard, setStories],
  );

  const moveTask = useCallback(
    (taskId: string, column: BoardColumn) =>
      setTasks((previous) => {
        const tasksById = new Map(previous.map((task) => [task.id, task]));
        const task = tasksById.get(taskId);
        const runsById = new Map(runs.map((run) => [run.id, run]));
        if (!task || moveRefusal(task, column, tasksById, runsById) !== null) return previous;
        return patchById(previous, taskId, { work: { kind: 'human', column } });
      }),
    [runs, setTasks],
  );

  const setTaskPriority = useCallback(
    (taskId: string, priority: Priority | null) => setTasks((previous) => patchById(previous, taskId, { priority })),
    [setTasks],
  );

  const addTask = useCallback(
    (storyId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const boardId = stories.find((story) => story.id === storyId)?.boardId;
      if (!boardId) throw new Error(`Unknown story ${storyId}`);
      const key = nextKey(projectOfBoard(boardId));
      setTasks((previous) => [
        ...previous,
        {
          id: `tsk-${String(Date.now())}`,
          key,
          boardId,
          storyId,
          title: trimmed,
          work: { kind: 'human', column: 'backlog' },
          priority: null,
          waitsFor: [],
        },
      ]);
    },
    [nextKey, projectOfBoard, setTasks, stories],
  );

  return useMemo(
    () => ({ addBoard, archiveBoard, unarchiveBoard, addStory, moveTask, addTask, setTaskPriority }),
    [addBoard, archiveBoard, unarchiveBoard, addStory, moveTask, addTask, setTaskPriority],
  );
}

interface DependencySources {
  boards: readonly Board[];
  tasks: readonly BoardTask[];
  setTasks: Setter<BoardTask[]>;
}

function useTaskDependencies({ boards, tasks, setTasks }: DependencySources) {
  const projectOfTask = useProjectOfTask(boards);

  const addTaskDependency = useCallback(
    (taskId: string, dependencyKey: string): string | null => {
      const dependency = findByKey(tasks, dependencyKey);
      if (!dependency) return `No task has the key ${dependencyKey.trim().toUpperCase()}.`;
      const refusal = dependencyRefusal(tasks, projectOfTask, taskId, dependency.id);
      if (refusal) return refusal;
      setTasks((previous) => addToListOf(previous, taskId, 'waitsFor', dependency.id));
      return null;
    },
    [projectOfTask, setTasks, tasks],
  );

  const removeTaskDependency = useCallback(
    (taskId: string, dependencyId: string) => setTasks((previous) => removeFromListOf(previous, taskId, 'waitsFor', dependencyId)),
    [setTasks],
  );

  return useMemo(() => ({ addTaskDependency, removeTaskDependency }), [addTaskDependency, removeTaskDependency]);
}

interface WorkSources {
  runs: readonly Run[];
  boards: readonly Board[];
  setTasks: Setter<BoardTask[]>;
}

function refuseWaiting(target: BoardTask, tasks: readonly BoardTask[], runs: readonly Run[]): void {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const runsById = new Map(runs.map((run) => [run.id, run]));
  if (boardColumn(target, tasksById, runsById) === 'backlog') throw new Error(`${target.key} still waits for other tasks`);
}

function useTaskWork({ runs, boards, setTasks }: WorkSources) {
  const setTaskWork = useCallback(
    (taskId: string, work: TaskWork) => setTasks((previous) => patchById(previous, taskId, { work })),
    [setTasks],
  );

  const setRunTask = useCallback(
    (runId: string, taskId: string | null) => {
      const run = runs.find((item) => item.id === runId);
      if (!run) throw new Error(`Unknown run ${runId}`);
      setTasks((previous) => {
        const linked = previous.find(({ work }) => work.kind === 'agent' && work.runId === runId);
        if (taskId === null) {
          if (!linked || linked.work.kind !== 'agent') throw new Error(`No task linked to ${runId}`);
          const work: TaskWork = linked.work.previousWork ?? { kind: 'human', column: runColumn(run) };
          return previous.map((task) => (task === linked ? { ...task, work } : task));
        }

        const target = previous.find((item) => item.id === taskId);
        const board = boards.find((item) => item.id === target?.boardId);
        if (linked || !target || target.work.kind === 'agent' || board?.projectId !== run.projectId) {
          throw new Error(`Cannot link task ${taskId} to run ${runId}`);
        }
        refuseWaiting(target, previous, runs);
        const work: TaskWork = { kind: 'agent', runId, previousWork: target.work };
        return previous.map((task) => (task === target ? { ...task, work } : task));
      });
    },
    [boards, runs, setTasks],
  );

  const assignTask = useCallback(
    (taskId: string, assignee: TaskAssignee) =>
      setTaskWork(taskId, assignee === 'agent' ? { kind: 'to_start' } : { kind: 'human', column: 'backlog' }),
    [setTaskWork],
  );

  return useMemo(() => ({ setRunTask, assignTask }), [setRunTask, assignTask]);
}

export function useMockBoards({ runs, nextKey }: Pick<WorkSources, 'runs'> & { nextKey: (projectId: string) => string }) {
  const [boards, setBoards] = useState<Board[]>(INITIAL_BOARDS);
  const [stories, setStories] = useState<Story[]>(INITIAL_STORIES);
  const [tasks, setTasks] = useState<BoardTask[]>(INITIAL_TASKS);
  const actions = useBoardActions({ runs, boards, stories, nextKey, setBoards, setStories, setTasks });
  const dependencies = useTaskDependencies({ boards, tasks, setTasks });
  const work = useTaskWork({ runs, boards, setTasks });
  const tickets = useTickets({ boards, stories, tasks, setStories, setTasks });
  const store = useMemo<BoardsStore>(
    () => ({ boards, stories, tasks, ...actions, ...dependencies, ...work, ...tickets }),
    [boards, stories, tasks, actions, dependencies, work, tickets],
  );
  return { store, setBoards, setStories, setTasks };
}
