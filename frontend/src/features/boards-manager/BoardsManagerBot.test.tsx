import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { BoardsManagerBot } from './BoardsManagerBot';

function AddedTasks() {
  const added = useBoardsStore().tasks.filter((task) => task.title === 'Audit contrast tokens');
  return <output aria-label="Added tasks">{added.map((task) => task.storyId).join()}</output>;
}

describe('BoardsManagerBot', () => {
  it('opens from the floating launcher, summarizes the active board, and closes', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-1" />
      </PrototypeStoreProvider>,
    );

    const launcher = screen.getByRole('button', { name: 'Open Ember · Boards Manager' });
    fireEvent.click(launcher);

    const dialog = screen.getByRole('dialog', { name: 'Ember · Boards Manager' });
    expect(dialog).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Summarize board' }));
    expect(screen.getByText(/Prototype Refactor \(Nightdokk\): \d+ stories/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Blockers' }));
    expect(screen.getByText(/Blockers on Prototype Refactor \(Nightdokk\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close Ember · Boards Manager' }));
    expect(screen.queryByRole('dialog', { name: 'Ember · Boards Manager' })).not.toBeInTheDocument();
  });

  it('creates a task on the current board when instructed via text', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-2" defaultOpen />
        <AddedTasks />
      </PrototypeStoreProvider>,
    );

    const input = screen.getByLabelText('Ask Ember · Boards Manager');
    fireEvent.change(input, { target: { value: 'add task: Audit contrast tokens' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByText(/Added "Audit contrast tokens" to story/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Added tasks' })).toHaveTextContent(/^st-2$/);
  });

  it('keeps separate persisted chat threads per board', () => {
    const { rerender } = render(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-1" defaultOpen />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Summarize board' }));
    expect(screen.getByText(/Prototype Refactor \(Nightdokk\): \d+ stories/)).toBeInTheDocument();

    rerender(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-2" defaultOpen />
      </PrototypeStoreProvider>,
    );
    expect(screen.queryByText(/Prototype Refactor \(Nightdokk\): \d+ stories/)).not.toBeInTheDocument();
  });
});
