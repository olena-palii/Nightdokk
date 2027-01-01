import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { BoardsView } from './BoardsView';
import { BoardsManagerBot } from '@/features/boards-manager/BoardsManagerBot';

const done = () => within(screen.getByRole('region', { name: 'All tasks Done' }));
const cards = () =>
  done()
    .getAllByRole('group')
    .map((card) => card.getAttribute('aria-label'));

it('opens on the small tasks, and shows older finished ones only when you ask', () => {
  render(
    <PrototypeStoreProvider>
      <BoardsView boardId={null} onSelectBoard={() => {}} onOpenRun={() => {}} />
    </PrototypeStoreProvider>,
  );
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Small tasks · Nightdokk');
  expect(screen.getByRole('heading', { name: 'Small tasks' })).toBeInTheDocument();
  expect(cards()).toEqual([
    'Write the how-to for adding a project',
    'Split the run store into slices',
    "Rename the session states to the API's words",
  ]);
  expect(done().getByText('last 7 days')).toBeInTheDocument();
  fireEvent.click(done().getByRole('button', { name: 'Show older' }));
  expect(cards()).toContain('Keep the chosen theme after a restart');
  expect(done().queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
  expect(done().queryByText('last 7 days')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));
  expect(screen.getByRole('menuitem', { name: 'New board' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: /Add a manager|Archive board/ })).not.toBeInTheDocument();
});

it('offers no new task in its chat, where it has no story to put one in', () => {
  render(
    <PrototypeStoreProvider>
      <BoardsManagerBot activeBoardId="brd-small-nd" defaultOpen />
    </PrototypeStoreProvider>,
  );
  const chat = within(screen.getByRole('dialog', { name: 'Nightdokk lead' }));
  expect(chat.getByText(/help manage/)).toHaveTextContent('Ask for a summary or the next priority.');
  expect(chat.queryByText(/add task:/)).not.toBeInTheDocument();
});
