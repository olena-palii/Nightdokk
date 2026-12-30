import { chooseValue } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { BoardsView } from '@/features/boards/BoardsView';

function NewTaskButtons() {
  const { addTask } = useBoardsStore();
  return ['First new task', 'Second new task'].map((title) => (
    <button key={title} type="button" onClick={() => addTask('st-2', title)}>
      Create {title}
    </button>
  ));
}

describe('task priority', () => {
  it('orders a column by priority, and puts a task that needs you first among equals', () => {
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

    chooseValue(within(doing).getByRole('combobox', { name: 'Priority of Mute chimes during screen sharing' }), 'P4');
    expect(titles()).toEqual([
      'Fix chime playing twice on wake',
      'Tune chime envelope to prevent clipping',
      'Add volume slider to chime settings',
      'Mute chimes during screen sharing',
      'Fade out long chimes',
    ]);
    const priorities = within(doing)
      .getAllByRole('combobox')
      .map((select) => select.getAttribute('data-value'));
    expect(priorities).toEqual(['P0', 'P1', 'P3', 'P4', 'none']);

    chooseValue(within(doing).getByRole('combobox', { name: 'Priority of Mute chimes during screen sharing' }), 'P1');
    expect(titles()).toEqual([
      'Fix chime playing twice on wake',
      'Mute chimes during screen sharing',
      'Tune chime envelope to prevent clipping',
      'Add volume slider to chime settings',
      'Fade out long chimes',
    ]);
  });

  it('gives new tasks the next key and no priority, and moves a task up when it becomes P0', () => {
    render(
      <PrototypeStoreProvider>
        <NewTaskButtons />
        <BoardsView boardId="brd-2" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create First new task' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Second new task' }));

    const ready = screen.getByRole('region', { name: 'Multi-currency Validation Ready' });
    const titles = () =>
      within(ready)
        .getAllByRole('group')
        .map((card) => card.getAttribute('aria-label'));
    expect(titles()).toEqual(['Group statement lines by merchant', 'First new task', 'Second new task']);
    const second = within(ready).getByRole('group', { name: 'Second new task' });
    expect(within(second).getByText('GC-21')).toBeInTheDocument();

    const picker = within(second).getByRole('combobox', { name: 'Priority of Second new task' });
    expect(picker).toHaveAttribute('data-value', 'none');
    chooseValue(picker, 'P0');
    expect(titles()).toEqual(['Second new task', 'Group statement lines by merchant', 'First new task']);
    expect(picker).toHaveAttribute('data-value', 'P0');
  });
});
