import { act, cleanup, render } from '@testing-library/react';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { canCancelRun } from '@/domain/runState';
import { boardColumn, taskRun } from '@/domain/tasks';
import { boardColumns, type BoardTask, type Run } from '@/domain/types';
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

const runOf = ({ runs }: Stores, task: BoardTask): Run | undefined =>
  task.work.kind === 'agent' ? runs.find(({ id }) => task.work.kind === 'agent' && id === task.work.runId) : undefined;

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
  merge: (stores, task) => stores.decidePr(runOf(stores, task)?.id ?? '', { kind: 'approved' }),
};

function checkGuarantees({ tasks, runs }: Stores): void {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const columnOf = (task: BoardTask) => boardColumn(task, tasksById, runsById);
  const isOpen = (id: string) => columnOf(tasksById.get(id) as BoardTask) !== 'done';
  for (const task of tasks) {
    const column = columnOf(task);
    const blocked = task.waitsFor.some(isOpen);
    if (column === 'ready') expect(blocked, `${task.key} is in Ready with a blocker`).toBe(false);
    if (column === 'backlog') expect(blocked, `${task.key} is in Backlog without a blocker`).toBe(true);
    const run = taskRun(task, runsById);
    if (run && canCancelRun(run)) expect(['doing', 'review'], `${task.key} has an active run`).toContain(column);
    if (run && column === 'done') expect(run.pr?.state, `${task.key} is Done`).toBe('merged');
  }
}

it('keeps the guarantees of tickets after any sequence of actions', () => {
  const step = fc.record({ name: fc.constantFrom(...Object.keys(actions)), task: fc.nat(), other: fc.nat(), choice: fc.nat() });
  fc.assert(
    fc.property(fc.array(step, { minLength: 1, maxLength: 25 }), (steps) => {
      const stores = renderStores();
      try {
        checkGuarantees(stores());
        for (const { name, task, other, choice } of steps) {
          const { tasks } = stores();
          const before = pick(tasks, task);
          const wasWaiting = boardColumnOf(stores(), before) === 'backlog';
          act(() => actions[name]?.(stores(), before, pick(tasks, other), choice));
          checkGuarantees(stores());
          const after = stores().tasks.find(({ id }) => id === before.id) as BoardTask;
          if (wasWaiting && name !== 'stopWaiting') expect(boardColumnOf(stores(), after), `${name} started ${before.key}`).toBe('backlog');
        }
      } finally {
        cleanup();
      }
    }),
    { numRuns: 60 },
  );
});

function boardColumnOf({ tasks, runs }: Stores, task: BoardTask) {
  return boardColumn(task, new Map(tasks.map((item) => [item.id, item])), new Map(runs.map((run) => [run.id, run])));
}
