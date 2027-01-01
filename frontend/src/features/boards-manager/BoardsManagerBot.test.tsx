import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { askSuggested } from '@/test/askSuggested';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore, type BoardsStore } from '@/store/boards';
import { BoardsManagerBot } from './BoardsManagerBot';

function AddedTasks() {
  const added = useBoardsStore().tasks.filter((task) => task.title === 'Audit contrast tokens');
  return <output aria-label="Added tasks">{added.map((task) => task.parentId).join()}</output>;
}

describe('BoardsManagerBot', () => {
  it('opens from the floating launcher, summarizes the active board, and closes', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-1" />
      </PrototypeStoreProvider>,
    );

    const launcher = screen.getByRole('button', { name: 'Open Run reliability · Manager' });
    fireEvent.click(launcher);

    const dialog = screen.getByRole('dialog', { name: 'Run reliability · Manager' });
    expect(dialog).toBeInTheDocument();

    askSuggested('Summarize board');
    expect(screen.getByText(/Prototype Refactor \(Nightdokk\): \d+ stories/)).toBeInTheDocument();

    askSuggested('Blockers');
    expect(screen.getByText(/Blockers on Prototype Refactor \(Nightdokk\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close Run reliability · Manager' }));
    expect(screen.queryByRole('dialog', { name: 'Run reliability · Manager' })).not.toBeInTheDocument();
  });

  it('creates a task on the current board when instructed via text', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-2" defaultOpen />
        <AddedTasks />
      </PrototypeStoreProvider>,
    );

    const input = screen.getByLabelText('Ask Statement import · Manager');
    fireEvent.change(input, { target: { value: 'add task: Audit contrast tokens' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByText(/Added "Audit contrast tokens" to story/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Added tasks' })).toHaveTextContent(/^st-2$/);
  });

  it('gives the first task of a new board a story named after the board', () => {
    function EmptyBoard() {
      const { addBoard, boards } = useBoardsStore();
      const added = boards.find(({ name }) => name === 'Launch');
      const { stories, tasks } = useBoardsStore();
      const story = stories.find(({ boardId }) => boardId === added?.id);
      const inStory = tasks.filter(({ parentId }) => parentId === story?.id).map(({ title }) => title);
      return added ? (
        <>
          <BoardsManagerBot activeBoardId={added.id} defaultOpen />
          {story && <output aria-label="New story">{`${story.title}: ${inStory.join()}`}</output>}
        </>
      ) : (
        <button type="button" onClick={() => addBoard('nightdokk', 'Launch')}>
          Add the board
        </button>
      );
    }
    render(
      <PrototypeStoreProvider>
        <EmptyBoard />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add the board' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'add task: Write the announcement' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText(/Added "Write the announcement" to a new story "Launch"/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'New story' })).toHaveTextContent('Launch: Write the announcement');
  });

  it('keeps the chosen manager while you look at an archived board', () => {
    const board = (id: string) => (
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId={id} defaultOpen />
      </PrototypeStoreProvider>
    );
    const { rerender } = render(board('brd-1'));
    rerender(board('brd-arch-2'));
    expect(screen.getByLabelText('Ask Run reliability · Manager')).toBeVisible();
  });

  it('splits a ticket by its key, and leaves one with an agent as it is', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-1" defaultOpen />
        <AddedTasks />
      </PrototypeStoreProvider>,
    );
    const ask = (value: string) => {
      fireEvent.change(screen.getByLabelText('Ask Run reliability · Manager'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    };
    ask('split ND-6: Audit contrast tokens');
    expect(screen.getByText(/^ND-6 has an agent/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Added tasks' })).toBeEmptyDOMElement();
    ask('split nd-11: Audit contrast tokens');
    expect(screen.getByText(/as a part of ND-11/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Added tasks' })).toHaveTextContent(/^tsk-7$/);
  });

  it('talks to the manager of the board, each with its own conversation', () => {
    const board = (id: string) => (
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId={id} defaultOpen />
      </PrototypeStoreProvider>
    );
    const { rerender } = render(board('brd-1'));
    askSuggested('Summarize board');
    expect(screen.getByText(/Prototype Refactor \(Nightdokk\): \d+ stories/)).toBeInTheDocument();

    rerender(board('brd-2'));
    expect(screen.getByRole('dialog', { name: 'Statement import · Manager' })).toBeInTheDocument();
    expect(screen.queryByText(/Prototype Refactor \(Nightdokk\): \d+ stories/)).toBeNull();

    rerender(board('brd-1'));
    expect(screen.getByText(/Prototype Refactor \(Nightdokk\): \d+ stories/)).toBeInTheDocument();
  });

  it('suggests a story without parts like any other ticket', () => {
    const current: { boards?: BoardsStore } = {};
    function Boards() {
      current.boards = useBoardsStore();
      return null;
    }
    render(
      <PrototypeStoreProvider>
        <BoardsManagerBot activeBoardId="brd-4" defaultOpen />
        <Boards />
      </PrototypeStoreProvider>,
    );
    act(() => void current.boards?.addStory('brd-4', 'Round every corner'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'What is next?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText(/^Next suggested task on UI Polish/)).toHaveTextContent('Round every corner');
  });
});
