import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { BoardsView } from './BoardsView';

function dragWithMouse(from: Element, to: Element) {
  const mouse = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
  document.elementFromPoint = () => to;
  HTMLElement.prototype.setPointerCapture = () => undefined;
  fireEvent.pointerDown(from, { ...mouse, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(from, { ...mouse, clientX: 60, clientY: 10 });
  fireEvent.pointerUp(from, { ...mouse, buttons: 0, clientX: 60, clientY: 10 });
}

afterEach(() => {
  Reflect.deleteProperty(document, 'elementFromPoint');
  Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
});

describe('BoardsView', () => {
  it('renders Jira-style story swimlanes by default and switches to flat All tasks view', () => {
    const onSelectBoard = vi.fn();
    const onOpenRun = vi.fn();

    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={onSelectBoard} onOpenRun={onOpenRun} />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('button', { name: 'Grouped by story' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'Story: Modular Feature Architecture' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Story: Visual Gallery & Theme Tokens' })).toBeInTheDocument();

    const meter = screen.getByRole('meter', { name: 'Prototype Refactor progress' });
    expect(meter).toHaveAttribute('aria-valuenow', '33');
    expect(meter).toHaveAttribute('aria-valuetext', '33% · Done: 6 · Review: 2 · Doing: 4 · Ready: 3 · Backlog: 3');
    expect(screen.getByText('6 / 18 done')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Modular Feature Architecture progress' })).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByRole('meter', { name: 'Visual Gallery & Theme Tokens progress' })).toHaveAttribute('aria-valuenow', '50');

    fireEvent.click(screen.getByRole('button', { name: 'All tasks' }));
    expect(screen.getByRole('button', { name: 'All tasks' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'All tasks Done' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'All tasks Done' })).getByText('Add Switch contrast in dark mode'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Statement Importer' }));
    expect(onSelectBoard).toHaveBeenCalledWith('brd-2');
  });

  it('navigates board tabs with arrow keys, Home and End', () => {
    function BoardNavigation() {
      const [boardId, setBoardId] = useState('brd-1');
      return <BoardsView boardId={boardId} onSelectBoard={setBoardId} onOpenRun={vi.fn()} />;
    }

    render(
      <PrototypeStoreProvider>
        <BoardNavigation />
      </PrototypeStoreProvider>,
    );

    const tablist = screen.getByRole('tablist', { name: 'Boards' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.length).toBeGreaterThan(1);
    const [first, second] = tabs;
    const last = tabs.at(-1);
    if (!first || !second || !last) throw new Error('Expected multiple boards');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');

    first.focus();
    expect(fireEvent.keyDown(first, { key: 'ArrowRight', altKey: true })).toBe(true);
    expect(first).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(second, { key: 'End' });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'Home' });
    expect(first).toHaveFocus();
  });

  it('adds a new task to a story in the backlog column', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );

    const input = screen.getByLabelText('Add task to Modular Feature Architecture');
    fireEvent.change(input, { target: { value: 'Verify keyboard navigation' } });
    fireEvent.submit(input);

    expect(input).toHaveValue('');
    const backlogColumn = screen.getByRole('region', {
      name: 'Modular Feature Architecture Backlog',
    });
    expect(within(backlogColumn).getByText('Verify keyboard navigation')).toBeInTheDocument();
    expect(screen.getByText('6 / 19 done')).toBeInTheDocument();
  });

  it('moves a task to another column via drag and drop and updates progress', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );

    expect(screen.queryByLabelText('Column for Add Playwright visual smoke test')).not.toBeInTheDocument();

    const doneColumn = screen.getByRole('region', {
      name: 'Modular Feature Architecture Done',
    });
    dragWithMouse(screen.getByText('Add Playwright visual smoke test'), doneColumn);
    fireEvent.click(within(doneColumn).getByText('Add Playwright visual smoke test'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    expect(within(doneColumn).getByText('Add Playwright visual smoke test')).toBeInTheDocument();

    const meter = screen.getByRole('meter', { name: 'Prototype Refactor progress' });
    expect(meter).toHaveAttribute('aria-valuenow', '39');
    expect(screen.getByText('7 / 18 done')).toBeInTheDocument();
  });

  it('shows human/ai task speech-bubble buttons and locks drag-and-drop for AI-driven tasks', () => {
    const onOpenRun = vi.fn();

    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={onOpenRun} />
      </PrototypeStoreProvider>,
    );

    const backlogColumn = screen.getByRole('region', {
      name: 'Modular Feature Architecture Backlog',
    });
    fireEvent.click(within(backlogColumn).getByRole('button', { name: 'Delegate' }));
    expect(within(backlogColumn).queryByText('Add Playwright visual smoke test')).not.toBeInTheDocument();
    const delegatedColumn = screen.getByRole('region', {
      name: 'Modular Feature Architecture Ready',
    });
    dragWithMouse(within(delegatedColumn).getByText('Add Playwright visual smoke test'), backlogColumn);
    expect(within(delegatedColumn).getByText('Add Playwright visual smoke test')).toBeInTheDocument();
    expect(within(delegatedColumn).getByRole('button', { name: "Let's start?" })).toBeInTheDocument();

    const doingColumn = screen.getByRole('region', {
      name: 'Modular Feature Architecture Doing',
    });
    expect(within(doingColumn).queryByText('Review ready')).not.toBeInTheDocument();
    dragWithMouse(within(doingColumn).getByText('Extract AI Limits header widget'), backlogColumn);
    expect(within(doingColumn).getByText('Extract AI Limits header widget')).toBeInTheDocument();
    fireEvent.click(within(doingColumn).getByRole('button', { name: 'Needs you' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-104');

    const runningDoingColumn = screen.getByRole('region', {
      name: 'Container Security & SQLite Hygiene Doing',
    });
    fireEvent.click(within(runningDoingColumn).getByRole('button', { name: 'Working' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-102');

    const humanReviewColumn = screen.getByRole('region', {
      name: 'Modular Feature Architecture Review',
    });
    expect(within(humanReviewColumn).queryByRole('button', { name: 'Review ready' })).not.toBeInTheDocument();

    const aiReviewColumn = screen.getByRole('region', {
      name: 'Full-Page Review & Screenshot Diff Review',
    });
    expect(within(aiReviewColumn).queryByText('Needs you')).not.toBeInTheDocument();
    fireEvent.click(within(aiReviewColumn).getByRole('button', { name: 'Working' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-107');

    const doneColumn = screen.getByRole('region', {
      name: 'Modular Feature Architecture Done',
    });
    expect(within(doneColumn).queryByText('Needs you')).not.toBeInTheDocument();
    expect(within(doneColumn).queryByText('Review ready')).not.toBeInTheDocument();
    fireEvent.click(within(doneColumn).getByRole('button', { name: 'Done' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-111');
  });

  it('shows why stopped agents stopped and puts tasks that need you first', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-5" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );

    const doing = screen.getByRole('region', { name: 'Notification Chimes Doing' });
    const titles = within(doing)
      .getAllByRole('group')
      .map((card) => card.getAttribute('aria-label'));
    const buttons = within(doing)
      .getAllByRole('button')
      .filter((button) => !titles.includes(button.textContent));
    expect(buttons.map((button) => button.textContent)).toEqual(['FernFailed', 'PLAN.md', 'NoriResumes 03:18', 'PLAN.md', 'NoriQueued']);
  });

  it('plans a delegated task with questions, a plan change, and approval before queueing an agent', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );

    const ready = screen.getByRole('region', { name: 'Visual Gallery & Theme Tokens Ready' });
    fireEvent.click(within(ready).getByRole('button', { name: "Let's start?" }));

    const dialog = screen.getByRole('dialog', { name: 'Add Full-Page Review gallery page' });
    const answer = (text: string) => {
      fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: text } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Answer' }));
    };
    answer('B) Feature');
    expect(within(ready).getByRole('button', { name: 'Answer question' })).toBeInTheDocument();
    answer('A) Automated tests only');
    expect(within(ready).getByRole('button', { name: 'Approve plan' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Change plan' }));
    answer('Skip the dark theme');
    expect(within(dialog).getByText('Adjusted: Skip the dark theme')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve plan' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const doing = screen.getByRole('region', { name: 'Visual Gallery & Theme Tokens Doing' });
    expect(within(doing).getByText('Add Full-Page Review gallery page')).toBeInTheDocument();
    expect(within(doing).getByRole('button', { name: 'Queued' })).toBeInTheDocument();
  });

  it('creates another board in the same project', () => {
    function CreateHarness() {
      const [boardId, setBoardId] = useState('brd-2');
      const created = useBoardsStore().boards.find((board) => board.name === 'Q1 Roadmap');
      return (
        <>
          <BoardsView boardId={boardId} onSelectBoard={setBoardId} onOpenRun={vi.fn()} />
          <output aria-label="Project of the new board">{created?.projectId}</output>
        </>
      );
    }

    render(
      <PrototypeStoreProvider>
        <CreateHarness />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('tab', { name: 'Release v0.2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New board' }));
    const input = screen.getByLabelText('New board name');
    fireEvent.change(input, { target: { value: 'Q1 Roadmap' } });
    fireEvent.submit(input);

    expect(screen.getByRole('tab', { name: 'Q1 Roadmap' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('status', { name: 'Project of the new board' })).toHaveTextContent('grand-capital');
  });

  it('archives a board and browses/restores archived boards', () => {
    function ArchiveHarness() {
      const [boardId, setBoardId] = useState('brd-1');
      return <BoardsView boardId={boardId} onSelectBoard={setBoardId} onOpenRun={vi.fn()} />;
    }

    render(
      <PrototypeStoreProvider>
        <ArchiveHarness />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('button', { name: 'Archived (2)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));

    expect(screen.queryByRole('tab', { name: 'Prototype Refactor' })).not.toBeInTheDocument();
    const archivedToggle = screen.getByRole('button', { name: 'Archived (3)' });
    fireEvent.click(archivedToggle);

    const filterInput = screen.getByLabelText('Filter archived boards');
    fireEvent.change(filterInput, { target: { value: 'Prototype Refactor' } });
    expect(screen.getByText('Prototype Refactor')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getByRole('tab', { name: 'Prototype Refactor' })).toBeInTheDocument();
  });

  it('filters board tasks and collapses/expands all stories', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );

    const filterInput = screen.getByLabelText('Filter board tasks');
    fireEvent.change(filterInput, { target: { value: 'unknown task' } });
    expect(screen.getByText(/No tasks match this filter/)).toBeInTheDocument();
    fireEvent.change(filterInput, { target: { value: 'Playwright' } });
    expect(screen.getByText('Add Playwright visual smoke test')).toBeInTheDocument();
    expect(screen.queryByText('Build standalone component gallery')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Build standalone component gallery')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByRole('region', { name: 'Modular Feature Architecture Backlog' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByRole('region', { name: 'Modular Feature Architecture Backlog' })).toBeInTheDocument();
  });
});
