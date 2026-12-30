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
  const path = (key: string) => screen.getByRole('button', { name: `Path to ${key}` });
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
  const aside = () => card('Measure the start time').className.includes('opacity-45');
  const upgrade = card('Test the upgrade on a copy of the data');

  fireEvent.pointerEnter(upgrade);
  expect(aside()).toBe(true);
  fireEvent.pointerLeave(upgrade);
  expect(aside()).toBe(false);

  fireEvent.click(card('Freeze the list of changes'));
  expect(aside()).toBe(false);
  fireEvent.pointerEnter(upgrade);
  expect(aside()).toBe(true);

  fireEvent.click(upgrade);
  fireEvent.pointerEnter(card('Measure the start time'));
  expect(aside()).toBe(true);
  fireEvent.click(upgrade);
  expect(aside()).toBe(false);
});
