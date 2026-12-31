import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseValue } from '@/test/select';
import { stubObjectUrls } from '@/test/objectUrls';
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
  fireEvent.click(within(screen.getByRole('group', { name: title })).getByRole('button', { name: title }));
  return screen.getByRole('region', { name: `Details of ${title}` });
}

type Relation = 'Parts' | 'Part of' | 'Depends on' | 'Blocks' | 'Related to' | 'Fixes issue';
const KINDS: Record<Relation, string> = {
  'Part of': 'part-of',
  'Depends on': 'depends-on',
  Blocks: 'blocks',
  Parts: 'parts',
  'Related to': 'related',
  'Fixes issue': 'fixes',
};

const PART_FIELD = 'Title of a new ticket, or a key';

function openRelations(title: string) {
  const details = openDetails(title);
  fireEvent.click(within(details).getByRole('tab', { name: /^Relations/ }));
  return details;
}

function relate(details: HTMLElement, name: Relation, key: string) {
  chooseValue(within(details).getByRole('combobox', { name: 'Kind of relation' }), KINDS[name]);
  const field = name === 'Parts' ? PART_FIELD : 'Key of the ticket';
  fireEvent.change(within(details).getByRole('textbox', { name: field }), { target: { value: key } });
  fireEvent.click(within(details).getByRole('button', { name: 'Add' }));
}

afterEach(() => vi.unstubAllGlobals());

describe('task details', () => {
  it("shows what a task waits for on its card while it is not done, and on both tasks' details", () => {
    renderBoard('brd-2');
    const card = screen.getByRole('group', { name: 'Fix rounding on multi-currency statement exports' });
    expect(within(card).getByText(/waits for/)).toHaveTextContent('waits for GC-5');

    const dialog = openRelations('Fix rounding on multi-currency statement exports');
    expect(within(within(dialog).getByRole('region', { name: 'Depends on' })).getByText('GC-5')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close task details' }));

    const dependency = openRelations('Reject mixed-currency CSV rows');
    expect(within(within(dependency).getByRole('region', { name: 'Blocks' })).getByText('GC-6')).toBeInTheDocument();
  });

  it('shows the status of each related task as on the board, and follows its changes', () => {
    renderBoard('brd-1');
    const title = 'Build standalone component gallery';
    const blocker = () => within(within(openRelations('Add Playwright visual smoke test')).getByRole('region', { name: 'Depends on' }));
    expect(blocker().getByRole('listitem')).toHaveTextContent('Review');
    chooseValue(within(openDetails(title)).getByRole('combobox', { name: `Status of ${title}` }), 'doing');
    expect(blocker().getByRole('listitem')).toHaveTextContent('Doing');
  });

  it.each([
    { state: 'waiting while another task blocks it', opened: 'Highlight P0/P1 findings in decision rail', shown: /ND-16.*Waiting$/ },
    { state: 'ready once nothing blocks it', opened: 'Status filter chips for Obsidian notes', shown: /ND-24.*Ready$/ },
  ])('shows a related task as $state', ({ opened, shown }) => {
    renderBoard('brd-1');
    const blocks = within(openRelations(opened)).getByRole('region', { name: 'Blocks' });
    expect(within(blocks).getByRole('listitem')).toHaveTextContent(shown);
  });

  it('shows an issue as open or resolved, not with the status of the task that fixes it', () => {
    renderBoard('brd-1');
    const found = within(within(openRelations('Extract AI Limits header widget')).getByRole('region', { name: 'Issues found' }));
    const [open, resolved] = found.getAllByRole('listitem');
    expect(resolved).toHaveTextContent(/ND-35.*Resolved$/);
    expect(open).toHaveTextContent(/ND-36.*Open$/);
  });

  it('lists tickets from the nearest to done to the furthest, then done ones, each by number', () => {
    renderBoard('brd-1');
    const details = openRelations('Extract AI Limits header widget');
    for (const key of ['ND-10', 'ND-8', 'ND-27', 'ND-33', 'ND-7', 'ND-5', 'ND-9']) relate(details, 'Related to', key);
    const rows = within(within(details).getByRole('region', { name: 'Related to' })).getAllByRole('listitem');
    expect(rows.map((row) => /ND-\d+/.exec(row.textContent)?.[0])).toEqual(['ND-7', 'ND-9', 'ND-33', 'ND-27', 'ND-8', 'ND-5', 'ND-10']);
  });

  it('counts the relations of every kind on the tab, and follows what is added and removed', () => {
    renderBoard('brd-2');
    const details = openRelations('Show account names in transfers');
    const tab = within(details).getByRole('tab', { name: /^Relations/ });
    expect(tab).toHaveTextContent(/^Relations1$/);
    relate(details, 'Depends on', 'GC-6');
    relate(details, 'Related to', 'GC-5');
    expect(tab).toHaveTextContent(/^Relations3$/);
    fireEvent.click(within(details).getByRole('button', { name: 'Stop waiting for GC-6' }));
    expect(tab).toHaveTextContent(/^Relations2$/);
  });

  it('refuses a task that waits for itself and a dependency that makes a circle', () => {
    renderBoard('brd-2');
    const dialog = openRelations('Reject mixed-currency CSV rows');

    relate(dialog, 'Depends on', 'gc-5');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('GC-5 cannot wait for itself.');

    relate(dialog, 'Depends on', 'GC-6');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('GC-5 would wait for itself: GC-5 → GC-6 → GC-5.');

    relate(dialog, 'Depends on', 'ND-5');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('another');
  });

  it('makes the tasks of a story wait for what the story depends on', () => {
    renderBoard('brd-1');
    const story = 'Container Security & SQLite Hygiene';
    const task = 'Audit container mount exclusions';
    const status = () => within(screen.getByRole('region', { name: `${story} Waiting` })).queryByRole('group', { name: task });
    fireEvent.click(within(screen.getByRole('region', { name: `Story: ${story}` })).getByRole('button', { name: story }));
    const pane = screen.getByRole('region', { name: `Details of ${story}` });
    fireEvent.click(within(pane).getByRole('tab', { name: /^Relations/ }));
    expect(status()).toBeNull();
    relate(pane, 'Depends on', 'ND-4');
    expect(status()).toHaveTextContent('waits for ND-4');

    const parents = within(openRelations(task)).getByRole('region', { name: 'Waits with its parent' });
    expect(within(parents).getByText('ND-4')).toBeVisible();

    const done = openRelations('Cache the parsed workflow file');
    expect(within(done).getByText('Done', { exact: true })).toBeVisible();
    expect(within(done).queryByRole('region', { name: 'Waits with its parent' })).not.toBeInTheDocument();
  });

  it('adds and removes a dependency chosen by key', () => {
    renderBoard('brd-2');
    const dialog = openRelations('Show account names in transfers');
    relate(dialog, 'Depends on', 'GC-6');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close task details' }));

    const card = screen.getByRole('group', { name: 'Show account names in transfers' });
    expect(within(card).getByText(/waits for/)).toHaveTextContent('waits for GC-6');

    const again = openRelations('Show account names in transfers');
    fireEvent.click(within(again).getByRole('button', { name: 'Stop waiting for GC-6' }));
    expect(within(card).queryByText(/waits for/)).not.toBeInTheDocument();
  });

  it('edits task name and adds/removes waited-for-by dependents', () => {
    renderBoard('brd-2');
    const dialog = openRelations('Reject mixed-currency CSV rows');

    relate(dialog, 'Blocks', 'GC-7');
    const waitedSection = within(dialog).getByRole('region', { name: 'Blocks' });
    expect(within(waitedSection).getByText('GC-7')).toBeInTheDocument();
    fireEvent.click(within(waitedSection).getByRole('button', { name: 'Stop GC-7 waiting for GC-5' }));
    expect(within(dialog).queryByText('GC-7')).not.toBeInTheDocument();

    const rename = (value: string, key: string) => {
      fireEvent.click(within(within(dialog).getByRole('heading', { level: 2 })).getByRole('button'));
      const name = within(dialog).getByRole('textbox', { name: 'Name' });
      fireEvent.change(name, { target: { value } });
      fireEvent.keyDown(name, { key });
    };
    rename('Not this', 'Escape');
    expect(screen.queryByText('Not this')).not.toBeInTheDocument();
    rename('Reject mixed-currency CSV imports', 'Enter');
    expect(screen.getByRole('group', { name: 'Reject mixed-currency CSV imports' })).toBeInTheDocument();
  });

  it('shows a relation that blocks nothing on both tasks, and removes it from either', () => {
    renderBoard('brd-2');
    const first = openRelations('Show account names in transfers');
    relate(first, 'Related to', 'GC-8');
    expect(within(first).getByRole('alert')).toHaveTextContent('GC-8 cannot be related to itself.');
    relate(first, 'Related to', 'GC-5');
    relate(first, 'Related to', 'GC-5');
    expect(within(first).getByRole('alert')).toHaveTextContent('GC-8 is already related to GC-5.');

    const second = openRelations('Reject mixed-currency CSV rows');
    expect(within(within(second).getByRole('region', { name: 'Related to' })).getByText('GC-8')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Show account names in transfers' })).queryByText('Blocked')).not.toBeInTheDocument();
    fireEvent.click(within(second).getByRole('button', { name: 'Remove the relation to GC-8' }));
    expect(within(openRelations('Show account names in transfers')).queryByText('GC-5')).not.toBeInTheDocument();
  });

  it('opens a related task in the same pane, also when it is on another board', () => {
    renderBoard('brd-1');
    const first = openRelations('Add Playwright visual smoke test');
    relate(first, 'Related to', 'ND-33');
    const related = within(within(first).getByRole('region', { name: 'Related to' }));
    fireEvent.click(related.getByRole('button', { name: 'Unify hover colors on secondary buttons' }));

    const second = screen.getByRole('region', { name: 'Details of Unify hover colors on secondary buttons' });
    expect(screen.queryByRole('region', { name: 'Details of Add Playwright visual smoke test' })).not.toBeInTheDocument();
    fireEvent.click(within(second).getByRole('tab', { name: /^Relations/ }));
    expect(screen.getByRole('tab', { name: /^Prototype Refactor/, selected: true })).toBeInTheDocument();
    fireEvent.click(within(second).getByRole('button', { name: 'Add Playwright visual smoke test' }));
    expect(screen.getByRole('region', { name: 'Details of Add Playwright visual smoke test' })).toBeInTheDocument();
  });

  it('keeps a description and the attached files of a task', async () => {
    stubObjectUrls();
    renderBoard('brd-2');
    const title = 'Group statement lines by merchant';
    const details = openDetails(title);
    fireEvent.click(within(details).getByRole('button', { name: 'Add description' }));
    fireEvent.change(within(details).getByRole('textbox', { name: 'Description text' }), { target: { value: 'Use the **short** name.' } });
    fireEvent.click(within(details).getByRole('button', { name: 'Save' }));
    fireEvent.change(within(details).getByLabelText('Files to attach'), {
      target: { files: [new File(['a'], 'names.csv'), new File(['b'], 'old.csv')] },
    });
    expect(within(details).queryByRole('button', { name: /^Drop files here/ })).not.toBeInTheDocument();
    fireEvent.click(within(details).getByRole('button', { name: 'Open names.csv' }));
    const preview = within(screen.getByRole('dialog', { name: 'names.csv' }));
    expect(await preview.findByText('a')).toBeVisible();
    expect(preview.getByRole('link', { name: 'Download names.csv' })).toHaveAttribute('download', 'names.csv');
    fireEvent.click(preview.getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(within(details).getByRole('button', { name: 'Delete old.csv' }));
    fireEvent.click(within(details).getByRole('button', { name: 'Close task details' }));

    const again = openDetails(title);
    expect(within(again).getByText('short')).toBeInTheDocument();
    expect(within(again).getByText('names.csv')).toBeInTheDocument();
    expect(within(again).queryByText('old.csv')).not.toBeInTheDocument();
  });

  it('saves a description with Enter, but not with Shift+Enter or while a word is composed', () => {
    renderBoard('brd-2');
    const details = openDetails('Show account names in transfers');
    fireEvent.click(within(details).getByRole('button', { name: 'Add description' }));
    const field = within(details).getByRole('textbox', { name: 'Description text' });
    fireEvent.change(field, { target: { value: 'Use the full name.' } });
    expect(fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(field, { key: 'Enter', isComposing: true })).toBe(true);
    expect(field).toBeInTheDocument();
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
    expect(field).not.toBeInTheDocument();
    expect(within(details).getByText('Use the full name.')).toBeInTheDocument();
  });

  it('keeps every version of a description and compares it with the one before', () => {
    renderBoard('brd-2');
    const details = openDetails('Show account names in transfers');
    const describe = (button: string, value: string) => {
      fireEvent.click(within(details).getByRole('button', { name: button }));
      fireEvent.change(within(details).getByRole('textbox', { name: 'Description text' }), { target: { value } });
      fireEvent.click(within(details).getByRole('button', { name: 'Save' }));
    };
    describe('Add description', 'Use the full name.');
    fireEvent.click(within(details).getByText('Use the full name.'));
    fireEvent.click(within(details).getByRole('button', { name: 'Cancel' }));
    describe('Edit description', 'Use the short name.');
    fireEvent.click(within(details).getByRole('tab', { name: /^Versions/ }));

    const changes = within(within(details).getByRole('list', { name: 'Changed lines' })).getAllByRole('listitem');
    expect(changes.map((line) => line.textContent)).toEqual(['−Use the full name.', '+Use the short name.']);
    fireEvent.click(within(details).getByRole('button', { name: /^Version 1/ }));
    fireEvent.click(within(details).getByRole('button', { name: 'Show the text' }));
    expect(within(within(details).getByRole('region', { name: 'Version' })).getByText('Use the full name.')).toBeVisible();
  });

  it('shows a comment that must be checked on the card until it is checked', () => {
    renderBoard('brd-2');
    const title = 'Group statement lines by merchant';
    const details = openDetails(title);
    const card = screen.getByRole('group', { name: title });
    fireEvent.click(within(details).getByRole('tab', { name: /^Comments/ }));
    const comment = (kind: string, text: string) => {
      fireEvent.focus(within(details).getByRole('textbox', { name: 'Comment text' }));
      fireEvent.click(within(details).getByRole('button', { name: kind }));
      fireEvent.change(within(details).getByRole('textbox', { name: 'Comment text' }), { target: { value: text } });
      fireEvent.click(within(details).getByRole('button', { name: 'Add comment' }));
    };

    comment('Learned', 'Names can repeat.');
    expect(within(details).getByText('Names can repeat.')).toBeInTheDocument();
    expect(within(card).queryByText(/to check/)).not.toBeInTheDocument();

    comment('Must check', 'Closed accounts.');
    expect(within(card).getByText('1 to check')).toBeInTheDocument();
    fireEvent.click(within(details).getByRole('button', { name: 'Mark as checked' }));
    expect(within(card).queryByText(/to check/)).not.toBeInTheDocument();
  });

  it('shows a comment that must be checked on the row of its story until it is checked', () => {
    renderBoard('brd-2');
    const title = 'Multi-currency Validation';
    const row = screen.getByRole('region', { name: `Story: ${title}` });
    fireEvent.click(within(row).getByRole('button', { name: title }));
    const details = screen.getByRole('region', { name: `Details of ${title}` });
    fireEvent.click(within(details).getByRole('tab', { name: /^Comments/ }));
    fireEvent.focus(within(details).getByRole('textbox', { name: 'Comment text' }));
    fireEvent.click(within(details).getByRole('button', { name: 'Must check' }));
    fireEvent.change(within(details).getByRole('textbox', { name: 'Comment text' }), { target: { value: 'Rates of closed days.' } });
    expect(within(row).queryByText(/to check/)).not.toBeInTheDocument();
    fireEvent.click(within(details).getByRole('button', { name: 'Add comment' }));
    expect(within(row).getByText('1 to check')).toBeInTheDocument();
    fireEvent.click(within(details).getByRole('button', { name: 'Mark as checked' }));
    expect(within(row).queryByText(/to check/)).not.toBeInTheDocument();
  });

  it('moves a task between a story and no story, from the task and from the story', () => {
    renderBoard('brd-2');
    const title = 'Show account names in transfers';
    const story = 'Multi-currency Validation';
    const loose = () => within(screen.getByRole('region', { name: 'Tasks: Without a story' }));
    fireEvent.click(within(openRelations(title)).getByRole('button', { name: 'Take GC-8 out of GC-4' }));
    expect(loose().getByText(title)).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('region', { name: `Story: ${story}` })).getByRole('button', { name: story }));
    const pane = screen.getByRole('region', { name: `Details of ${story}` });
    fireEvent.click(within(pane).getByRole('tab', { name: /^Relations/ }));
    const add = (key: string) => {
      fireEvent.change(within(pane).getByRole('textbox', { name: PART_FIELD }), { target: { value: key } });
      fireEvent.click(within(pane).getByRole('button', { name: 'Add' }));
    };
    add('ND-5');
    expect(within(pane).getByRole('alert')).toHaveTextContent('GC-4 is in another project than ND-5.');
    add('gc-8');
    expect(within(within(pane).getByRole('region', { name: 'Parts' })).getByText('GC-8')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tasks: Without a story' })).not.toBeInTheDocument();
  });

  it('turns a task into a story in its place, with its agent, status and priority', () => {
    renderBoard('brd-1');
    const title = 'Extract AI Limits header widget';
    const pane = () => within(screen.getByRole('region', { name: `Details of ${title}` }));
    const card = () => within(screen.getByRole('group', { name: title }));
    openRelations(title);
    const priority = card().getByRole('combobox', { name: `Priority of ${title}` }).textContent;
    chooseValue(pane().getByRole('combobox', { name: `Type of ${title}` }), 'story');

    const lane = within(screen.getByRole('region', { name: `Story: ${title}` }));
    expect(lane.getByTitle('Modular Feature Architecture')).toBeVisible();
    expect(within(lane.getByRole('region', { name: `${title} Doing` })).getByRole('group', { name: title })).toBeVisible();
    expect(card().getByRole('button', { name: /Answer/ })).toBeVisible();
    expect(card().getByRole('combobox', { name: `Priority of ${title}` })).toHaveTextContent(priority);

    chooseValue(pane().getByRole('combobox', { name: `Type of ${title}` }), 'bug');
    expect(screen.queryByRole('region', { name: `Story: ${title}` })).toBeNull();
    expect(card().getByRole('button', { name: /Answer/ })).toBeVisible();
  });

  it('offers to give the agent to the first part or to cancel its run when you split a ticket', () => {
    renderBoard('brd-1');
    const [title, part] = ['Extract AI Limits header widget', 'Audit container mount exclusions'];
    const details = openRelations(title);
    const agentOf = (task: string) => within(screen.getByRole('group', { name: task })).queryByRole('button', { name: /Answer/ });
    relate(details, 'Parts', 'ND-99');
    expect(within(details).queryByRole('button', { name: 'Cancel its run' })).toBeNull();
    relate(details, 'Parts', 'ND-27');
    expect(within(details).getByRole('alert')).toHaveTextContent('ND-6 has an agent');
    expect(within(details).getByRole('button', { name: 'Cancel its run' })).toBeVisible();
    fireEvent.click(within(details).getByRole('button', { name: 'Give the agent to ND-27' }));
    expect(agentOf(part)).toBeVisible();
    expect(agentOf(title)).toBeNull();
    expect(within(details).queryByRole('alert')).toBeNull();
    expect(within(details).getByRole('textbox', { name: PART_FIELD })).toHaveValue('');
  });

  it('makes a new part from a title, and asks first what happens to the run', () => {
    renderBoard('brd-1');
    const title = 'Extract AI Limits header widget';
    const details = openRelations(title);
    relate(details, 'Parts', 'Move the styles');
    expect(within(details).getByRole('alert')).toHaveTextContent('ND-6 has an agent');
    expect(screen.queryByRole('group', { name: 'Move the styles' })).toBeNull();
    fireEvent.click(within(details).getByRole('button', { name: 'Give the agent to the new ticket' }));
    const card = within(screen.getByRole('group', { name: 'Move the styles' }));
    expect(card.getByRole('button', { name: /Answer/ })).toBeVisible();
    expect(card.getByTitle(title)).toBeVisible();

    relate(details, 'Parts', 'Remove the old widget');
    const parts = within(within(details).getByRole('region', { name: 'Parts' }));
    expect(parts.getAllByRole('listitem')).toHaveLength(2);
    expect(within(screen.getByRole('group', { name: title })).getByText('0/2 done')).toBeVisible();
  });

  it('offers to link an issue on a bug, not on a task', () => {
    renderBoard('brd-2');
    const kinds = (title: string) => {
      const details = openRelations(title);
      fireEvent.click(within(details).getByRole('combobox', { name: 'Kind of relation' }));
      return screen.getAllByRole('option').map((option) => option.textContent);
    };
    expect(kinds('Show account names in transfers')).toEqual(['Part of', 'Parts', 'Depends on', 'Blocks', 'Related to']);
    expect(kinds('Fix rounding on multi-currency statement exports')).toContain('Fixes issue');
  });

  it('offers a task that waits no other status than "Won\'t do", and says what it waits for', () => {
    renderBoard('brd-2');
    const title = 'Fix rounding on multi-currency statement exports';
    const details = within(openDetails(title));
    expect(details.getByRole('combobox', { name: `Assignee of ${title}` })).toBeVisible();
    expect(details.getByRole('group', { name: 'Why it has this status' })).toHaveTextContent(/^Waits for GC-\d+/);
    fireEvent.click(details.getByRole('combobox', { name: `Status of ${title}` }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Waiting', "Won't do"]);
    fireEvent.click(screen.getByRole('option', { name: "Won't do" }));
    expect(details.getByRole('group', { name: 'Why it has this status' })).toHaveTextContent(/^Won't do · Today/);
  });

  it('marks a ticket whose run you cancelled until you allow a new run', () => {
    renderBoard('brd-2');
    const title = 'Group statement lines by merchant';
    const details = within(openDetails(title));
    const reason = details.getByRole('group', { name: 'Why it has this status' });
    const card = () => within(screen.getByRole('region', { name: 'Multi-currency Validation Ready' })).getByRole('group', { name: title });
    expect(reason).toHaveTextContent(/^Cancelled by you · Today/);
    expect(card()).toHaveTextContent('Cancelled by you');
    fireEvent.click(details.getByRole('button', { name: 'Allow a new run' }));
    expect(reason).toHaveTextContent(/^You allowed a new run$/);
    expect(card()).not.toHaveTextContent('Cancelled by you');
    expect(details.queryByRole('button', { name: 'Allow a new run' })).not.toBeInTheDocument();
  });

  it('changes the status from the details, and never offers Waiting to a task that nothing blocks', () => {
    renderBoard('brd-1');
    const title = 'Audit container mount exclusions';
    const status = () => within(openDetails(title)).getByRole('combobox', { name: `Status of ${title}` });
    fireEvent.click(status());
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Ready', 'Doing', 'Review', 'Done', "Won't do"]);
    fireEvent.click(screen.getByRole('option', { name: 'Review' }));
    expect(
      within(screen.getByRole('region', { name: 'Container Security & SQLite Hygiene Review' })).getByRole('group', { name: title }),
    ).toBeVisible();
  });
});
