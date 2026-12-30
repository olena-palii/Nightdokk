import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { dragWithMouse } from '@/test/drag';
import { RunBottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';
import { BoardsView } from '@/features/boards/BoardsView';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore, type BoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { BoardTaskField } from './BoardTaskField';

function renderRun(runId: string): () => BoardsStore {
  const current: { boards?: BoardsStore } = {};
  function Page() {
    current.boards = useBoardsStore();
    const run = useRunsStore().runs.find(({ id }) => id === runId);
    if (!run) throw new Error(`${runId} is missing`);
    return (
      <>
        <section aria-label="Run">
          <BoardTaskField run={run} />
          <RunBottleneckBadge runId={runId} />
        </section>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </>
    );
  }
  render(
    <PrototypeStoreProvider>
      <Page />
    </PrototypeStoreProvider>,
  );
  return () => current.boards as BoardsStore;
}

const TITLE = 'Centralize light/dark palette tokens';

it('shows the ticket of a finished run also after the ticket got a new part and became a story', () => {
  const boards = renderRun('run-111');
  act(() => void boards().putInside('ND-27', 'ND-5'));
  act(() => boards().takeOut('tsk-1'));
  act(() => boards().setTicketType('tsk-1', 'story'));
  expect(boards().tickets.find(({ key }) => key === 'ND-5')).toMatchObject({ type: 'story', parentId: null });
  expect(screen.getByRole('link', { name: TITLE })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'No task' })).not.toBeInTheDocument();
});

it('says what a finished run blocks after its ticket opened again', () => {
  const boards = renderRun('run-111');
  const run = within(screen.getByRole('region', { name: 'Run' }));
  act(() => void boards().addTaskDependency('tsk-19', 'ND-5'));
  expect(run.queryByText(/^Blocks/)).not.toBeInTheDocument();
  act(() => void boards().putInside('ND-24', 'ND-5'));
  expect(run.getByText('Blocks 1 task')).toBeVisible();
});

it('lets you drag a merged ticket with done parts back to Review', () => {
  const boards = renderRun('run-111');
  act(() => void boards().putInside('ND-10', 'ND-5'));
  const review = screen.getByRole('region', { name: 'Modular Feature Architecture Review' });
  dragWithMouse(within(screen.getByRole('group', { name: TITLE })).getByText(TITLE), review);
  fireEvent.click(review);
  expect(within(review).getByRole('group', { name: TITLE })).toBeVisible();
});

it('finds a nested task by every ticket above it, and names the nearest one', () => {
  const boards = renderRun('run-106');
  act(() => void boards().putInside('ND-27', 'ND-11'));
  fireEvent.click(screen.getByRole('button', { name: 'No task' }));
  const search = (value: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search board tasks' }), { target: { value } });
  const option = () => within(screen.getByRole('dialog')).getByRole('button', { name: /^Audit container mount exclusions/ });
  search('Full-Page Review');
  expect(option()).toHaveTextContent('Prototype Refactor / Add Full-Page Review gallery page');
  search('Visual Gallery');
  expect(option()).toBeVisible();
});
