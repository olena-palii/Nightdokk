import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { BoardsView } from '@/features/boards/BoardsView';

function renderBoard(boardId: string) {
  render(
    <PrototypeStoreProvider>
      <BoardsView boardId={boardId} onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
    </PrototypeStoreProvider>,
  );
}

function openDetails(title: string) {
  fireEvent.click(screen.getByRole('button', { name: title }));
  return screen.getByRole('dialog', { name: title });
}

function waitFor(dialog: HTMLElement, key: string) {
  fireEvent.change(within(dialog).getByRole('textbox', { name: /waits for$/ }), { target: { value: key } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Wait for it' }));
}

describe('task dependencies', () => {
  it("shows what a task waits for on its card while it is not done, and on both tasks' details", () => {
    renderBoard('brd-2');
    const card = screen.getByRole('group', { name: 'Fix rounding on multi-currency statement exports' });
    expect(within(card).getByText(/waits for/)).toHaveTextContent('waits for GC-5');

    const dialog = openDetails('Fix rounding on multi-currency statement exports');
    expect(within(within(dialog).getByRole('region', { name: 'Waits for' })).getByText('GC-5')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));

    const dependency = openDetails('Reject mixed-currency CSV rows');
    expect(within(within(dependency).getByRole('region', { name: 'Waited for by' })).getByText('GC-6')).toBeInTheDocument();
  });

  it('refuses a task that waits for itself and a dependency that makes a circle', () => {
    renderBoard('brd-2');
    const dialog = openDetails('Reject mixed-currency CSV rows');

    waitFor(dialog, 'gc-5');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('GC-5 cannot wait for itself.');

    waitFor(dialog, 'GC-6');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('GC-6 already waits for GC-5 (GC-6 → GC-5), so this would make a circle.');

    waitFor(dialog, 'ND-5');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('another');
  });

  it('adds and removes a dependency chosen by key', () => {
    renderBoard('brd-2');
    const dialog = openDetails('Show account names in transfers');
    waitFor(dialog, 'GC-6');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));

    const card = screen.getByRole('group', { name: 'Show account names in transfers' });
    expect(within(card).getByText(/waits for/)).toHaveTextContent('waits for GC-6');

    const again = openDetails('Show account names in transfers');
    fireEvent.click(within(again).getByRole('button', { name: 'Stop waiting for GC-6' }));
    expect(within(card).queryByText(/waits for/)).not.toBeInTheDocument();
  });

  it('edits task name and adds/removes waited-for-by dependents', () => {
    renderBoard('brd-2');
    const dialog = openDetails('Reject mixed-currency CSV rows');

    const waitedSection = within(dialog).getByRole('region', { name: 'Waited for by' });
    fireEvent.change(within(waitedSection).getByRole('textbox', { name: /waits for GC-5$/ }), {
      target: { value: 'GC-7' },
    });
    fireEvent.click(within(waitedSection).getByRole('button', { name: 'Add dependent' }));
    expect(within(waitedSection).getByText('GC-7')).toBeInTheDocument();

    fireEvent.click(within(waitedSection).getByRole('button', { name: 'Stop GC-7 waiting for GC-5' }));
    expect(within(waitedSection).queryByText('GC-7')).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Task name' }), {
      target: { value: 'Reject mixed-currency CSV imports' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('group', { name: 'Reject mixed-currency CSV imports' })).toBeInTheDocument();
  });
});
