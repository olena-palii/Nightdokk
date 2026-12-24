import { useCallback, useMemo, useState } from 'react';
import { runColumn } from '@/domain/tasks';
import { findByKey } from '@/domain/keys';
import { dependencyRefusal } from '@/domain/dependencies';
import { addToListOf, removeFromListOf, patchById } from '@/domain/lists';
import { createRun } from '@/mocks/createRun';
import { INITIAL_BOARDS, INITIAL_STORIES, INITIAL_TASKS } from '@/mocks/mockData';
import { profilePlan, managerSettings, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import { planArtifact } from '@/domain/planning';
import { PLAN_CHANGE_QUESTION, nextPlan, planSkippedStages } from '@/mocks/planner';
import { startingBudget } from '@/domain/limits';
import type { Priority } from '@/domain/priority';
import {
  runProvider,
  type Board,
  type BoardColumn,
  type BoardTask,
  type Run,
  type RunLimits,
  type Story,
  type TaskPlan,
  type TaskWork,
} from '@/domain/types';
import type { BoardsStore } from '@/store/boards';
import type { Setter } from './setter';
import { useProjectOfTask } from './useProjectOfTask';

interface BoardSources {
  boards: readonly Board[];
  stories: readonly Story[];
  nextKey: (projectId: string) => string;
  setBoards: Setter<Board[]>;
  setStories: Setter<Story[]>;
  setTasks: Setter<BoardTask[]>;
}

function useBoardActions({ boards, stories, nextKey, setBoards, setStories, setTasks }: BoardSources) {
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
      setTasks((previous) => previous.map((task) => (task.id === taskId ? { ...task, work: { kind: 'human', column } } : task))),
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

  const renameTask = useCallback(
    (taskId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      setTasks((previous) => patchById(previous, taskId, { title: trimmed }));
    },
    [setTasks],
  );

  const setTaskPriority = useCallback(
    (taskId: string, priority: Priority | null) => setTasks((previous) => patchById(previous, taskId, { priority })),
    [setTasks],
  );

  return useMemo(
    () => ({ addBoard, archiveBoard, unarchiveBoard, addStory, moveTask, addTask, renameTask, setTaskPriority }),
    [addBoard, archiveBoard, unarchiveBoard, addStory, moveTask, addTask, renameTask, setTaskPriority],
  );
}

interface DependencySources {
  boards: readonly Board[];
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  setTasks: Setter<BoardTask[]>;
}

function useTaskDependencies({ boards, stories, tasks, setTasks }: DependencySources) {
  const projectOfTask = useProjectOfTask(stories, boards);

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
  stories: readonly Story[];
  tasks: readonly BoardTask[];
  runLimits: RunLimits;
  setRuns: Setter<Run[]>;
  setTasks: Setter<BoardTask[]>;
}

function useTaskWork({ runs, boards, stories, tasks, runLimits, setRuns, setTasks }: WorkSources, profile: OrchestratorProfile) {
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
        const story = stories.find((item) => item.id === target?.storyId);
        const board = boards.find((item) => item.id === story?.boardId);
        if (linked || !target || target.work.kind === 'agent' || board?.projectId !== run.projectId) {
          throw new Error(`Cannot link task ${taskId} to run ${runId}`);
        }
        const work: TaskWork = { kind: 'agent', runId, previousWork: target.work };
        return previous.map((task) => (task === target ? { ...task, work } : task));
      });
    },
    [boards, runs, setTasks, stories],
  );

  const delegateTask = useCallback(
    (taskId: string) => setTaskWork(taskId, { kind: 'planning', plan: { state: 'not_started' } }),
    [setTaskWork],
  );

  const startPlanning = useCallback((taskId: string) => setTaskWork(taskId, { kind: 'planning', plan: nextPlan([]) }), [setTaskWork]);

  const startAgent = useCallback(
    (taskId: string) => {
      const task = tasks.find((item) => item.id === taskId);
      const story = stories.find((item) => item.id === task?.storyId);
      const board = boards.find((item) => item.id === story?.boardId);
      if (!task || !board || task.work.kind !== 'planning') return;
      const { plan } = task.work;
      if (plan.state === 'thinking' || plan.state === 'question') return;
      const skippedStages = planSkippedStages(plan.state === 'not_started' ? [] : plan.answers);
      const runId = `run-${String(Date.now())}`;
      const pipeline = profilePlan(profile, skippedStages);
      setRuns((previous) => [
        ...previous,
        createRun({
          id: runId,
          projectId: board.projectId,
          title: task.title,
          ...pipeline,
          status: { state: 'queued' },
          now: 'Waiting for a free agent',
          branch: `task/${task.id}`,
          maxRounds: Math.min(runLimits.maxRounds, managerSettings(profile).limits?.maxRounds ?? runLimits.maxRounds),
          budget: startingBudget(runLimits, runProvider(pipeline)),
          artifacts: plan.state === 'awaiting_approval' ? [planArtifact(plan.steps, plan.answers)] : [],
        }),
      ]);
      setTaskWork(taskId, { kind: 'agent', runId });
    },
    [boards, profile, runLimits, setRuns, setTaskWork, stories, tasks],
  );

  return useMemo(() => ({ setRunTask, delegateTask, startPlanning, startAgent }), [setRunTask, delegateTask, startPlanning, startAgent]);
}

function usePlanAnswers(setTasks: Setter<BoardTask[]>) {
  const updatePlan = useCallback(
    (taskId: string, update: (plan: TaskPlan) => TaskPlan) =>
      setTasks((previous) =>
        previous.map((task) =>
          task.id === taskId && task.work.kind === 'planning'
            ? { ...task, work: { kind: 'planning', plan: update(task.work.plan) } }
            : task,
        ),
      ),
    [setTasks],
  );

  const answerPlanQuestion = useCallback(
    (taskId: string, answer: string) =>
      updatePlan(taskId, (plan) => (plan.state === 'question' ? nextPlan([...plan.answers, { question: plan.question, answer }]) : plan)),
    [updatePlan],
  );

  const requestPlanChange = useCallback(
    (taskId: string) =>
      updatePlan(taskId, (plan) =>
        plan.state === 'awaiting_approval' ? { state: 'question', question: PLAN_CHANGE_QUESTION, answers: plan.answers } : plan,
      ),
    [updatePlan],
  );

  return useMemo(() => ({ answerPlanQuestion, requestPlanChange }), [answerPlanQuestion, requestPlanChange]);
}

export function useMockBoards(
  sources: Pick<WorkSources, 'runs' | 'runLimits' | 'setRuns'> & { profile: OrchestratorProfile; nextKey: (projectId: string) => string },
) {
  const { runs, runLimits, setRuns, profile, nextKey } = sources;
  const [boards, setBoards] = useState<Board[]>(INITIAL_BOARDS);
  const [stories, setStories] = useState<Story[]>(INITIAL_STORIES);
  const [tasks, setTasks] = useState<BoardTask[]>(INITIAL_TASKS);
  const actions = useBoardActions({ boards, stories, nextKey, setBoards, setStories, setTasks });
  const dependencies = useTaskDependencies({ boards, stories, tasks, setTasks });
  const work = useTaskWork({ runs, boards, stories, tasks, runLimits, setRuns, setTasks }, profile);
  const planAnswers = usePlanAnswers(setTasks);
  const store = useMemo<BoardsStore>(
    () => ({ boards, stories, tasks, ...actions, ...dependencies, ...work, ...planAnswers }),
    [boards, stories, tasks, actions, dependencies, work, planAnswers],
  );
  return { store, setBoards, setStories, setTasks };
}
