import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { chooseValue } from '@/test/select';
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

function chooseAction(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name }));
}

describe('BoardsView', () => {
  it('renders Jira-style story swimlanes by default and switches to the Status view', () => {
    const onSelectBoard = vi.fn();
    const onOpenRun = vi.fn();

    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={onSelectBoard} onOpenRun={onOpenRun} />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('button', { name: 'Story' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'Story: Modular Feature Architecture' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Story: Visual Gallery & Theme Tokens' })).toBeInTheDocument();

    const meter = screen.getByRole('meter', { name: 'Prototype Refactor progress' });
    expect(meter).toHaveAttribute('aria-valuenow', '52');
    expect(meter).toHaveAttribute('aria-valuetext', '52% · Done: 13 · Review: 2 · Doing: 4 · Ready: 3 · Waiting: 3');
    expect(screen.getByText('13 / 25 done')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Modular Feature Architecture progress' })).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByRole('meter', { name: 'Visual Gallery & Theme Tokens progress' })).toHaveAttribute('aria-valuenow', '50');

    fireEvent.click(screen.getByRole('button', { name: 'Status' }));
    expect(screen.getByRole('button', { name: 'Status' })).toHaveAttribute('aria-pressed', 'true');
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

  it('shows the key, title, story and area of a card in this order', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    const textOf = (title: string) => screen.getByRole('group', { name: title }).textContent;

    expect(textOf('Extract AI Limits header widget')).toMatch(/^ND-6P2Extract AI Limits header widgetui/);
    fireEvent.click(screen.getByRole('button', { name: 'Status' }));
    expect(textOf('Extract AI Limits header widget')).toMatch(/^ND-6P2Extract AI Limits header widgetModular Feature Architectureui/);
    expect(textOf('Build standalone component gallery')).toMatch(
      /^ND-7P1Build standalone component galleryModular Feature ArchitectureBlocks 1 task/,
    );
  });

  it('groups tasks by priority, and moves a task to its new priority', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Priority' }));
    const lanes = screen.getAllByRole('region', { name: /^Priority: / }).map((lane) => lane.getAttribute('aria-label'));
    expect(lanes).toEqual(['Priority: P0', 'Priority: P1', 'Priority: P2', 'Priority: P3', 'Priority: No priority']);

    const title = 'Quick capture form in top bar';
    expect(within(screen.getByRole('region', { name: 'P2 Doing' })).getByText(title)).toBeInTheDocument();
    chooseValue(screen.getByRole('combobox', { name: `Priority of ${title}` }), 'P0');
    expect(within(screen.getByRole('region', { name: 'P0 Doing' })).getByText(title)).toBeInTheDocument();
  });

  it('lists tasks by status, and by priority inside a status', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    const table = within(screen.getByRole('table', { name: 'Tasks of the board' }));
    expect(table.getAllByRole('rowheader').map((group) => group.textContent)).toEqual([
      'Review2',
      'Doing4',
      'Ready3',
      'Waiting3',
      'Done13',
    ]);
    const priorities = table.getAllByRole('combobox', { name: /^Priority of / }).map((picker) => picker.getAttribute('data-value'));
    expect(priorities).toHaveLength(25);
    expect(priorities.slice(0, 12)).toEqual(['P0', 'P1', 'P1', 'P2', 'P2', 'P2', 'P1', 'P2', 'none', 'P2', 'P3', 'P3']);
  });

  it('puts tasks without a story in their own row, and shows the story on a card only when the row does not', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-3" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    const card = (title: string) => within(screen.getByRole('group', { name: title }));
    const loose = within(screen.getByRole('region', { name: 'Tasks: Without a story' }));
    expect(
      loose
        .getAllByRole('group')
        .map((group) => group.getAttribute('aria-label'))
        .sort(),
    ).toEqual(['Announce the release', 'Measure the start time', 'Remove the old image', 'Update the screenshots in the README']);
    expect(card('Freeze the list of changes').queryByText('Ship v0.2')).not.toBeInTheDocument();

    dragWithMouse(loose.getByText('Announce the release'), screen.getByRole('region', { name: 'Ship v0.2 Done' }));
    fireEvent.click(screen.getByText('Announce the release'));
    expect(within(screen.getByRole('region', { name: 'Without a story Done' })).getByText('Announce the release')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByRole('group', { name: 'Remove the old image' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Status' }));
    expect(card('Freeze the list of changes').getByText('Ship v0.2')).toBeInTheDocument();
    expect(card('Remove the old image').queryByRole('img', { name: 'Story' })).not.toBeInTheDocument();
  });

  it('marks a bug and a task with different icons', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-2" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    const icon = (title: string, name: string) => within(screen.getByRole('group', { name: title })).getByRole('img', { name });
    expect(icon('Fix duplicate rows after re-import', 'Bug')).toBeInTheDocument();
    expect(icon('Show account names in transfers', 'Task')).toBeInTheDocument();
  });

  it('moves a waiting task to Ready when the task it waits for is done, and lets its agent start only then', () => {
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    const column = (name: string) => within(screen.getByRole('region', { name: `Modular Feature Architecture ${name}` }));
    const waiting = 'Add Playwright visual smoke test';
    dragWithMouse(column('Waiting').getByText(waiting), screen.getByRole('region', { name: 'Modular Feature Architecture Ready' }));
    fireEvent.click(column('Waiting').getByText(waiting));
    expect(column('Waiting').getByText(waiting)).toBeInTheDocument();
    expect(column('Waiting').getByText('Blocked')).toBeInTheDocument();
    chooseValue(column('Waiting').getByRole('combobox', { name: `Assignee of ${waiting}` }), 'agent');
    expect(column('Waiting').queryByRole('button', { name: "Let's start?" })).not.toBeInTheDocument();

    dragWithMouse(
      column('Review').getByText('Build standalone component gallery'),
      screen.getByRole('region', { name: 'Modular Feature Architecture Done' }),
    );
    fireEvent.click(column('Done').getByText('Build standalone component gallery'));
    expect(column('Ready').getByText(waiting)).toBeInTheDocument();
    expect(column('Ready').queryByText('Blocked')).not.toBeInTheDocument();
    expect(column('Ready').getByRole('button', { name: "Let's start?" })).toBeInTheDocument();
    chooseValue(column('Ready').getByRole('combobox', { name: `Assignee of ${waiting}` }), 'you');
    expect(column('Ready').queryByRole('button', { name: "Let's start?" })).not.toBeInTheDocument();
  });

  it('shows the whole order of the work in steps, with done tasks folded', () => {
    const onOpenRun = vi.fn();
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={onOpenRun} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    const timeline = within(screen.getByRole('region', { name: 'Timeline' }));
    const keys = (step: string) =>
      within(timeline.getByRole('region', { name: step }))
        .getAllByRole('listitem')
        .map((card) => /ND-\d+/.exec(card.textContent)?.[0]);
    expect(keys('Now')).toEqual(['ND-15', 'ND-7', 'ND-19', 'ND-26', 'ND-6', 'ND-23']);
    expect(keys('Can start')).toEqual(['ND-27', 'ND-11', 'ND-24']);
    expect(keys('Step 2')).toEqual(['ND-16', 'ND-8', 'ND-20']);

    expect(timeline.queryByRole('list', { name: 'Done tasks' })).not.toBeInTheDocument();
    fireEvent.click(timeline.getByRole('button', { name: 'Show 13 done' }));
    expect(within(timeline.getByRole('list', { name: 'Done tasks' })).getAllByRole('listitem')).toHaveLength(13);
    fireEvent.click(timeline.getByRole('button', { name: 'Agent · Needs you' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-104');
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
    expect(meter).toHaveAttribute('aria-valuenow', '56');
    expect(screen.getByText('14 / 25 done')).toBeInTheDocument();
  });

  it('shows human/ai task speech-bubble buttons and locks drag-and-drop for AI-driven tasks', () => {
    const onOpenRun = vi.fn();

    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-1" onSelectBoard={vi.fn()} onOpenRun={onOpenRun} />
      </PrototypeStoreProvider>,
    );

    const backlogColumn = screen.getByRole('region', { name: 'Modular Feature Architecture Waiting' });
    const readyColumn = screen.getByRole('region', { name: 'Container Security & SQLite Hygiene Ready' });
    const assigned = 'Audit container mount exclusions';
    chooseValue(within(readyColumn).getByRole('combobox', { name: `Assignee of ${assigned}` }), 'agent');
    dragWithMouse(
      within(readyColumn).getByText(assigned),
      screen.getByRole('region', { name: 'Container Security & SQLite Hygiene Done' }),
    );
    expect(within(readyColumn).getByText(assigned)).toBeInTheDocument();
    expect(within(readyColumn).getByRole('button', { name: "Let's start?" })).toBeInTheDocument();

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

  it('shows why stopped agents stopped', () => {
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
    expect(buttons.map((button) => button.textContent)).toEqual(['Resumes 03:18', 'PLAN.md', 'Failed', 'PLAN.md', 'Queued']);
  });

  it('opens the run of a task from its agent, whether the run is new, asks a question or has a plan to approve', () => {
    const onOpenRun = vi.fn();
    render(
      <PrototypeStoreProvider>
        <BoardsView boardId="brd-5" onSelectBoard={vi.fn()} onOpenRun={onOpenRun} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Answer question' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve plan' }));
    expect(onOpenRun.mock.calls).toEqual([['run-122'], ['run-123']]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows on its card that you paused a run while it plans', () => {
    function PauseRun() {
      const { pauseRun } = useRunsStore();
      return <button onClick={() => pauseRun('run-121')}>Pause the planning run</button>;
    }
    render(
      <PrototypeStoreProvider>
        <PauseRun />
        <BoardsView boardId="brd-5" onSelectBoard={vi.fn()} onOpenRun={vi.fn()} />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByRole('button', { name: 'Planning' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pause the planning run' }));
    expect(screen.getByRole('button', { name: 'Paused' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Planning' })).not.toBeInTheDocument();
  });

  it('closes the open task when you go to another board, and does not open it again when you come back', () => {
    function TwoBoards() {
      const [boardId, setBoardId] = useState('brd-1');
      return <BoardsView boardId={boardId} onSelectBoard={setBoardId} onOpenRun={vi.fn()} />;
    }
    render(
      <PrototypeStoreProvider>
        <TwoBoards />
      </PrototypeStoreProvider>,
    );
    const pane = () => screen.queryByRole('region', { name: 'Details of Add Playwright visual smoke test' });
    fireEvent.click(screen.getByRole('button', { name: 'Add Playwright visual smoke test' }));
    expect(pane()).toBeInTheDocument();
    const [first, second] = screen.getAllByRole('tab', { name: /./ });
    if (!first || !second) throw new Error('The mocks need two boards');
    fireEvent.click(second);
    expect(pane()).not.toBeInTheDocument();
    fireEvent.click(first);
    expect(screen.getByRole('button', { name: 'Add Playwright visual smoke test' })).toBeInTheDocument();
    expect(pane()).not.toBeInTheDocument();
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
    chooseAction('New board');
    const input = screen.getByLabelText('New board name');
    expect(input).toHaveFocus();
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

    chooseAction('Archive board');

    expect(screen.queryByRole('tab', { name: 'Prototype Refactor' })).not.toBeInTheDocument();
    chooseAction(/^Archived boards\s*3$/);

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
    expect(screen.queryByRole('region', { name: 'Modular Feature Architecture Waiting' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByRole('region', { name: 'Modular Feature Architecture Waiting' })).toBeInTheDocument();
  });
});
