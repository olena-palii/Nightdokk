import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { BoardsView } from '@/features/boards/BoardsView';
import { IssuesView } from '@/features/issues/IssuesView';

describe('issue task links', () =>
  it("links an issue to a task of its project by key and shows the issue's key on the task", () => {
    render(
      <PrototypeStoreProvider>
        <IssuesView
          tab="issues"
          dialog={null}
          onDialogChange={vi.fn()}
          tag={undefined}
          onTagChange={vi.fn()}
          onTabChange={vi.fn()}
          onOpenRun={vi.fn()}
        />
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    const row = screen.getByRole('row', { name: /Dark-mode border contrast/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Tasks that fix ND-37' }));
    const dialog = screen.getByRole('dialog', { name: 'Tasks that fix ND-37' });
    const link = (key: string) => {
      fireEvent.change(within(dialog).getByRole('textbox', { name: 'Task that fixes ND-37' }), { target: { value: key } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Link task' }));
    };

    link('OA-3');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('OA-3 is in another project');
    link('ND-99');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('No task has the key ND-99.');
    link('nd-10');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    link('ND-10');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('ND-10 is already linked.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));

    expect(within(row).getByText('ND-10')).toBeInTheDocument();
    const card = screen.getByRole('group', { name: 'Add Switch contrast in dark mode' });
    expect(within(card).getByText(/fixes/)).toHaveTextContent('fixes ND-37');
  }));
