import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { BoardsView } from '@/features/boards/BoardsView';
import { IssuesView } from '@/features/issues/IssuesView';

const cardTitles = () =>
  within(screen.getByRole('region', { name: 'Story: Multi-currency Validation' }))
    .getAllByRole('group')
    .map((card) => card.getAttribute('aria-label'));

describe('search by key', () => {
  it("finds a board task by its key in any case, and a story's tasks by the story key", () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-2" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByText('GC-3')).toBeInTheDocument();
    const filter = screen.getByRole('textbox', { name: 'Filter board tasks' });

    fireEvent.change(filter, { target: { value: 'gc-6' } });
    expect(cardTitles()).toEqual(['Fix rounding on multi-currency statement exports']);

    fireEvent.change(filter, { target: { value: 'GC-4' } });
    expect(cardTitles()).toHaveLength(11);

    fireEvent.change(filter, { target: { value: 'GC-60' } });
    expect(screen.getByText(/No tasks match this filter/)).toBeInTheDocument();
  });

  it('finds an issue by its key in any case', () => {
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
      </PrototypeStoreProvider>,
    );
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search issues' }), { target: { value: 'oa-10' } });
    expect(screen.getAllByRole('button', { name: /^Edit / })).toHaveLength(1);
    expect(screen.getByText('Agent looped 3× on WebAudio gain ramp without failing fast')).toBeInTheDocument();
  });
});
