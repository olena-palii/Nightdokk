import { act, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useBoardsStore } from '@/store/boards';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';
import { PrototypeStoreProvider } from '@/prototype/store';

function useTaskSlices() {
  return { ...useBoardsStore(), ...useIssuesStore(), ...useRunsStore() };
}

type TaskSlices = ReturnType<typeof useTaskSlices>;

function renderStore() {
  const current: { store: TaskSlices | null } = { store: null };
  function Probe() {
    current.store = useTaskSlices();
    return null;
  }
  render(
    <PrototypeStoreProvider>
      <Probe />
    </PrototypeStoreProvider>,
  );
  const store = () => {
    if (!current.store) throw new Error('The store is not rendered');
    return current.store;
  };
  return store;
}

const workOf = (store: TaskSlices, taskId: string) => store.tasks.find((task) => task.id === taskId)?.work.kind;

it('starts no agent while the plan is still being thought out or waits for an answer', () => {
  const store = renderStore();
  const asking = store().tasks.find((task) => task.work.kind === 'planning' && task.work.plan.state === 'question');
  if (!asking) throw new Error('The mocks need a plan with a question');
  act(() => {
    store().startAgent('tsk-24');
    store().startAgent(asking.id);
  });
  expect([workOf(store(), 'tsk-24'), workOf(store(), asking.id)]).toEqual(['planning', 'planning']);
});

it('starts an agent on a task that needs no plan, in dollars for a priced model', () => {
  const store = renderStore();
  const runsBefore = store().runs.length;
  act(() => store().startAgent('tsk-7'));
  expect(workOf(store(), 'tsk-7')).toBe('agent');
  expect(store().runs).toHaveLength(runsBefore + 1);
  expect(store().runs.at(-1)?.budget?.unit).toBe('usd');
});

it("gives an issue moved to another project that project's key and drops its task links", () => {
  const store = renderStore();
  const issue = store().issues.find((item) => item.projectId === 'nightdokk' && item.taskIds.length > 0);
  if (!issue) throw new Error('The mocks need an Nightdokk issue with a linked task');
  const { title, severity, state, tags } = issue;
  act(() => store().updateIssue(issue.id, { projectId: 'grand-capital', title, severity, state, tags }));
  const moved = store().issues.find((item) => item.id === issue.id);
  expect(moved?.key).toMatch(/^GC-\d+$/);
  expect(moved?.taskIds).toEqual([]);

  act(() => store().updateIssue(issue.id, { projectId: 'grand-capital', title: 'Renamed', severity, state, tags }));
  expect(store().issues.find((item) => item.id === issue.id)?.key).toBe(moved?.key);
});
