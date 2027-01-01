import { chooseValue } from '@/test/select';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { BoardsView } from './BoardsView';

function chooseAction(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

it('offers all boards when tabs overflow and selects a board from the list', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tablist' ? 200 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tablist' ? 500 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.getAttribute('role') === 'tablist') return new DOMRect(0, 0, 200, 30);
    if (this.getAttribute('role') === 'tab' && this.textContent.includes('Statement Importer')) return new DOMRect(250, 0, 100, 30);
    return new DOMRect(0, 0, 100, 30);
  });
  function View() {
    const [board, setBoard] = useState('brd-1');
    return <BoardsView boardId={board} onSelectBoard={setBoard} onOpenRun={() => {}} />;
  }
  render(
    <PrototypeStoreProvider>
      <View />
    </PrototypeStoreProvider>,
  );
  const picker = screen.getByRole('combobox', { name: 'All boards' });
  chooseValue(picker, 'brd-2');
  expect(screen.getByRole('tab', { name: 'Statement Importer' })).toHaveAttribute('aria-selected', 'true');
  expect(picker).toHaveAttribute('data-value', 'brd-2');
  expect(screen.getByRole('tablist', { name: 'Boards' }).scrollLeft).toBe(150);
});

it('leaves the board strip where you scrolled it when the page is drawn again', () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tab' ? new DOMRect(250, 0, 100, 30) : new DOMRect(0, 0, 200, 30);
  });
  const view = () => (
    <PrototypeStoreProvider>
      <BoardsView boardId="brd-2" onSelectBoard={() => {}} onOpenRun={() => {}} />
    </PrototypeStoreProvider>
  );
  const { rerender } = render(view());
  const tablist = screen.getByRole('tablist', { name: 'Boards' });
  expect(tablist.scrollLeft).toBeGreaterThan(0);
  tablist.scrollLeft = 20;
  rerender(view());
  expect(tablist.scrollLeft).toBe(20);
});

it('scrolls the board strip with arrow controls', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tablist' ? 200 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tablist' ? 500 : 0;
  });
  render(
    <PrototypeStoreProvider>
      <BoardsView boardId="brd-1" onSelectBoard={() => {}} onOpenRun={() => {}} />
    </PrototypeStoreProvider>,
  );
  const tablist = screen.getByRole('tablist', { name: 'Boards' });
  fireEvent.click(screen.getByRole('button', { name: 'Scroll boards right' }));
  expect(tablist.scrollLeft).toBe(160);
  fireEvent.click(screen.getByRole('button', { name: 'Scroll boards left' }));
  expect(tablist.scrollLeft).toBe(0);
});

it('pins the selected board first and remembers it across navigation', () => {
  sessionStorage.removeItem('nightdokk:pinned-boards');
  const view = (
    <PrototypeStoreProvider>
      <BoardsView boardId="brd-2" onSelectBoard={() => {}} onOpenRun={() => {}} />
    </PrototypeStoreProvider>
  );
  const { unmount } = render(view);
  chooseAction('Pin board');
  expect(screen.getAllByRole('tab')[0]).toHaveTextContent('Statement Importer');
  unmount();
  render(view);
  expect(screen.getAllByRole('tab')[0]).toHaveTextContent('Statement Importer');
  chooseAction('Unpin board');
  expect(screen.getAllByRole('tab')[0]).toHaveTextContent('Small tasks · Nightdokk');
  sessionStorage.removeItem('nightdokk:pinned-boards');
});
