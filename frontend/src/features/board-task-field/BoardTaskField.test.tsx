import { act, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore, type BoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { BoardTaskField } from './BoardTaskField';

it('shows the ticket of a finished run also after the ticket got a new part and became a story', () => {
  const current: { boards?: BoardsStore } = {};
  function Page() {
    current.boards = useBoardsStore();
    const run = useRunsStore().runs.find(({ id }) => id === 'run-111');
    return run ? <BoardTaskField run={run} /> : null;
  }
  render(
    <PrototypeStoreProvider>
      <Page />
    </PrototypeStoreProvider>,
  );
  const ticket = current.boards?.tickets.find(({ key }) => key === 'ND-5');
  if (!ticket) throw new Error('ND-5 is missing');
  act(() => void current.boards?.putInside('ND-27', 'ND-5'));
  act(() => current.boards?.takeOut(ticket.id));
  act(() => current.boards?.setTicketType(ticket.id, 'story'));
  expect(current.boards?.tickets.find(({ key }) => key === 'ND-5')).toMatchObject({ type: 'story', parentId: null });
  expect(screen.getByRole('link', { name: ticket.title })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'No task' })).not.toBeInTheDocument();
});
