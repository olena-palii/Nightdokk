import { chooseValue } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { BoardsView } from '@/features/boards/BoardsView';

describe('task priority', () => {
  it('keeps a task that needs you above tasks of higher priority', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-5" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    const doing = screen.getByRole('region', { name: 'Notification Chimes Doing' });
    const titles = () =>
      within(doing)
        .getAllByRole('group')
        .map((card) => card.getAttribute('aria-label'));

    chooseValue(within(doing).getByRole('combobox', { name: 'Priority of Debounce rapid notification bursts' }), 'P4');
    expect(titles()).toEqual([
      'Debounce rapid notification bursts',
      'Tune chime envelope to prevent clipping',
      'Add volume slider to chime settings',
    ]);
    const priorities = within(doing)
      .getAllByRole('combobox')
      .map((select) => select.getAttribute('data-value'));
    expect(priorities).toEqual(['P4', 'P1', 'P3']);
  });

  it('gives new tasks the next key and no priority, and moves a task up when it becomes P0', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-2" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    const addTask = (title: string) => {
      fireEvent.change(screen.getByRole('textbox', { name: 'Add task to Multi-currency Validation' }), {
        target: { value: title },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    };
    addTask('First new task');
    addTask('Second new task');

    const backlog = screen.getByRole('region', { name: 'Multi-currency Validation Backlog' });
    const titles = () =>
      within(backlog)
        .getAllByRole('group')
        .map((card) => card.getAttribute('aria-label'));
    expect(titles()).toEqual([
      'Fix rounding on multi-currency statement exports',
      'Compare totals with the bank',
      'First new task',
      'Second new task',
    ]);
    const second = within(backlog).getByRole('group', { name: 'Second new task' });
    expect(within(second).getByText('GC-17')).toBeInTheDocument();

    const picker = within(second).getByRole('combobox', { name: 'Priority of Second new task' });
    expect(picker).toHaveAttribute('data-value', 'none');
    chooseValue(picker, 'P0');
    expect(titles()).toEqual([
      'Second new task',
      'Fix rounding on multi-currency statement exports',
      'Compare totals with the bank',
      'First new task',
    ]);
    expect(picker).toHaveAttribute('data-value', 'P0');
  });
});
