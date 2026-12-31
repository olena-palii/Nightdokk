import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BoardsView } from '@/features/boards/BoardsView';
import { PrototypeStoreProvider } from '@/prototype/store';

it('keeps the path to a clicked card until it is clicked again or another card is', () => {
  render(
    <PrototypeStoreProvider>
      <BoardsView boardId="brd-3" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
    </PrototypeStoreProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
  const path = (key: string) => screen.getByRole('button', { name: `Paths of ${key}` });
  const card = (key: string) => {
    const found = path(key).closest('li');
    if (!found) throw new Error(`No card of ${key}`);
    return found;
  };
  expect(path('ND-63')).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(card('ND-63'));
  expect(path('ND-63')).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(within(card('ND-63')).getByRole('button', { name: 'Test the upgrade on a copy of the data' }));
  expect(path('ND-63')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(path('ND-65'));
  expect(path('ND-65')).toHaveAttribute('aria-pressed', 'true');
  expect(path('ND-63')).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(card('ND-65'));
  expect(path('ND-65')).toHaveAttribute('aria-pressed', 'false');
});

it('shows the path to the card under the pointer, but not while another path is kept', () => {
  render(
    <PrototypeStoreProvider>
      <BoardsView boardId="brd-3" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
    </PrototypeStoreProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
  const card = (title: string) => {
    const found = screen.getByRole('button', { name: title }).closest('li');
    if (!found) throw new Error(`No card of ${title}`);
    return found;
  };
  const aside = () => card('Measure the start time').dataset['look'] === 'aside';
  const upgrade = card('Test the upgrade on a copy of the data');

  fireEvent.pointerEnter(upgrade);
  expect(aside()).toBe(true);
  fireEvent.pointerLeave(upgrade);
  expect(aside()).toBe(false);

  fireEvent.pointerEnter(upgrade);

  fireEvent.click(upgrade);
  fireEvent.pointerEnter(card('Measure the start time'));
  expect(aside()).toBe(true);
  fireEvent.click(upgrade);
  expect(aside()).toBe(false);
});

it('leads from a card to every task that waits for it, and marks a card that blocks several', () => {
  const { container } = render(
    <PrototypeStoreProvider>
      <BoardsView boardId="brd-3" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
    </PrototypeStoreProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
  const card = (key: string) => screen.getByRole('button', { name: `Paths of ${key}` }).closest('li') as HTMLElement;
  const looks = () => ['ND-60', 'ND-62', 'ND-63', 'ND-64', 'ND-65', 'ND-61'].map((key) => card(key).dataset['look']);
  const arrows = (look: string) => container.querySelectorAll(`path[data-look="${look}"]`).length;
  expect(within(card('ND-60')).getByRole('img', { name: 'Blocks 12 tasks' })).toHaveTextContent('12');
  expect(within(card('ND-72')).queryByRole('img', { name: /^Blocks/ })).not.toBeInTheDocument();
  expect([arrows('before'), arrows('after')]).toEqual([0, 0]);

  fireEvent.click(card('ND-63'));
  expect(looks()).toEqual(['before', 'before', 'picked', 'after', 'aside', 'aside']);
  expect(arrows('before')).toBe(2);
  expect(arrows('after')).toBeGreaterThan(1);

  fireEvent.click(card('ND-60'));
  expect(looks()).toEqual(['picked', 'after', 'after', 'after', 'after', 'after']);
  expect(arrows('before')).toBe(0);
});

it('shows a task of another board that blocks this one, with the name of its board, and counts only its own tasks', () => {
  render(
    <PrototypeStoreProvider>
      <BoardsView boardId="brd-3" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
    </PrototypeStoreProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
  const now = screen.getByRole('region', { name: 'Now' });
  const blocker = within(now).getByRole('button', { name: 'Unify hover colors on secondary buttons' }).closest('li');
  expect(blocker).toHaveTextContent('Board UI Polish');
  const cards = within(now).getAllByRole('listitem');
  expect(within(now).getByRole('heading')).toHaveTextContent(`Now${String(cards.length - 1)}`);
  expect(screen.getByRole('button', { name: 'Paths of ND-67' }).closest('li')).toHaveTextContent('waits for ND-66, ND-33');
  expect(screen.getAllByText(/^Board /)).toHaveLength(1);
});
