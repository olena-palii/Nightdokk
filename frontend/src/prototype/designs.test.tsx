import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askSuggested } from '@/test/askSuggested';
import { stubObjectUrls } from '@/test/objectUrls';
import { pressBack } from '@/test/pressBack';
import { chooseValue, openList } from '@/test/select';
import { PrototypeApp } from './PrototypeShell';

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp />);
}

const click = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const listed = () =>
  within(screen.getByRole('table'))
    .getAllByRole('link')
    .map((link) => link.textContent);
const openTab = (name: RegExp) => {
  fireEvent.click(screen.getByRole('tab', { name }));
};
const filter = (name: string) => screen.getByRole('combobox', { name });
const row = (id: string) => within(screen.getByRole('row', { name: (name) => name.includes(id) }));
const tell = (text: string) => {
  const chat = within(screen.getByRole('dialog'));
  fireEvent.change(chat.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(chat.getByRole('button', { name: 'Send' }));
};
const heading = (name: string, level = 1) => screen.getByRole('heading', { level, name });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the list of designs', () => {
  it('filters by status, by having no manager and by id', () => {
    open('#/designs');
    expect(listed()).toHaveLength(11);

    chooseValue(filter('Manager'), 'none');
    openTab(/^Design/);
    expect(listed()).toEqual(['Sort the inbox with the keyboard']);

    openTab(/^All/);
    chooseValue(filter('Manager'), 'any');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search designs' }), { target: { value: 'design-23' } });
    expect(listed()).toEqual(['Import a statement twice without duplicates']);
  });

  it('shows the project only while designs of several projects are listed', () => {
    open('#/designs');
    const columns = () => screen.getAllByRole('columnheader').map((header) => header.textContent);
    expect(columns()).toContain('Project');
    const projects = within(screen.getByRole('group', { name: 'Project filter' }));
    fireEvent.click(projects.getByRole('button', { name: 'GrandCapital' }));
    expect(columns()).toEqual(['Status', 'ID', 'Design', 'Manager', 'Time']);
    fireEvent.click(projects.getByRole('button', { name: 'All projects' }));
    expect(columns()).toContain('Project');
  });

  it('takes several features and several areas at once, and clears them', () => {
    open('#/designs');
    chooseValue(filter('Feature'), 'containers');
    chooseValue(filter('Feature'), 'chimes');
    expect(listed()).toEqual(['One chime for a burst of notifications', 'A container sees only the folders it needs']);
    expect(filter('Feature')).toHaveTextContent('chimes +1');

    fireEvent.keyDown(filter('Feature'), { key: 'Escape' });
    chooseValue(filter('Area'), 'infra');
    expect(listed()).toEqual(['A container sees only the folders it needs']);
    chooseValue(filter('Area'), 'ui');
    expect(listed()).toHaveLength(2);

    fireEvent.click(openList(filter('Area')).getByRole('option', { name: 'Select all' }));
    fireEvent.keyDown(filter('Area'), { key: 'Escape' });
    fireEvent.click(openList(filter('Feature')).getByRole('option', { name: 'Select all' }));
    expect(listed()).toHaveLength(11);
  });

  it('groups the designs by the day of their last event, newest first, with only the time in the row', () => {
    open('#/designs');
    const days = screen.getAllByRole('rowheader').map((day) => day.textContent);
    expect(days).toEqual(['Today 13 Dec', 'Yesterday 12 Dec', 'Sunday 6 Dec', 'Thursday 26 Nov']);
    expect(row('design-31').getByText('23:20')).toBeVisible();
    expect(listed().slice(0, 2)).toEqual(['Show the review report as a checklist', 'One chime for a burst of notifications']);
  });

  it('names the status of a design and says in short what waits for the user', () => {
    open('#/designs');
    expect(row('design-28').getByRole('img', { name: 'In progress' })).toBeVisible();
    expect(row('design-28').getByText('6 changes').parentElement).toHaveAttribute('data-tone', 'attention');
    expect(row('design-28').getByText('6 changes since your approval')).toBeInTheDocument();
    expect(row('design-31').getByText('1 change').parentElement).toHaveAttribute('data-tone', 'quiet');
    expect(row('design-34').getByText('To approve')).toBeVisible();
    expect(row('design-38').queryByText(/change|approve/)).not.toBeInTheDocument();
  });

  it('keeps the tab while the user looks at a design and comes back', async () => {
    open('#/designs');
    openTab(/^Cancelled/);
    fireEvent.click(screen.getByRole('row', { name: /design-20/ }));
    expect(heading('A separate app for the phone')).toBeVisible();
    await pressBack('← Back to Designs');
    expect(listed()).toEqual(['Group statement lines by merchant', 'A separate app for the phone']);
  });

  it('gives a new idea the next number', async () => {
    open('#/designs');
    click('New idea');
    const dialog = within(screen.getByRole('dialog', { name: 'New idea' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Title' }), { target: { value: 'Quiet hours' } });
    fireEvent.change(dialog.getByRole('textbox', { name: 'A few lines' }), { target: { value: 'No sounds at night.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create idea' }));
    expect(heading('Quiet hours')).toBeVisible();
    expect(window.location.hash).toBe('#/designs/design-44');
    expect(screen.getByRole('article', { name: 'Text of the design' })).toHaveTextContent('No sounds at night.');

    await pressBack('← Back to Designs');
    expect(heading('Designs')).toBeVisible();
    expect(listed()).toContain('Quiet hours');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('links to a design', () => {
  it('leads from a run to its design and back', async () => {
    open('#/run/run-103/overview');
    fireEvent.click(screen.getByRole('link', { name: 'design-28' }));
    expect(heading('Import statements in several currencies')).toBeVisible();
    await pressBack('← Back to Run');
    expect(window.location.hash).toBe('#/run/run-103/overview');
  });

  it('opens the version a task was made from, with its lines marked, shows what changed since then, and goes back', async () => {
    open('#/boards/brd-2');
    const card = within(screen.getByRole('group', { name: 'Show account names in transfers' }));
    fireEvent.click(card.getByRole('link', { name: 'design-28' }));
    expect(heading('Version 1', 2)).toBeVisible();
    const marked = [...screen.getByRole('article', { name: 'Text of the design' }).querySelectorAll('.marked-line')];
    expect(marked.map((line) => line.textContent)).toEqual([
      'Transfers show the names of both accounts.',
      'Transfers show the names of both accounts',
    ]);
    click('Show the change');
    expect(heading('Version 7', 2)).toBeVisible();
    expect(screen.getByRole('list', { name: 'Changed lines' })).toHaveTextContent('or the IBAN when there is no name');
    await pressBack('← Back to Boards');
    expect(window.location.hash).toBe('#/boards/brd-2');
  });

  it('names every line of the design in the details of its task', () => {
    open('#/boards/brd-2');
    click('Show account names in transfers');
    const places = within(screen.getByRole('region', { name: 'From the design' }));
    expect(places.getAllByRole('link', { name: /^design-28, version 1, line \d+$/ })).toHaveLength(2);
    expect(places.getByText(/Changed in version 7/)).toBeVisible();
  });

  it('lists the points of a design that have no task, and the tasks whose line changed', () => {
    open('#/designs/design-28');
    openTab(/^Plan$/);
    const uncovered = screen.getByRole('region', { name: 'Points without a task' });
    expect(uncovered).toHaveTextContent('The page works on a phone');
    expect(uncovered).not.toHaveTextContent('Totals match');
    const moved = screen.getByRole('region', { name: 'Changed after the task was made' });
    expect(within(moved).getAllByRole('listitem')).toHaveLength(1);
    expect(moved).toHaveTextContent('GC-8');
  });

  it('leads from the details of a task to the design of its story', () => {
    open('#/boards/brd-1');
    click('Keyboard shortcut for inbox triage');
    fireEvent.click(within(screen.getByRole('region', { name: /^Details of/ })).getByRole('link', { name: /^design-12/ }));
    expect(heading('Reply to a run from the inbox')).toBeVisible();
    expect(screen.queryByRole('region', { name: /^Details of/ })).not.toBeInTheDocument();
  });
});

const region = (name: string) => screen.getByRole('region', { name });
const titles = () => screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);

it('reads as one document that ends with the criteria, and shows the plan on its own tab', () => {
  open('#/designs/design-34');
  expect(titles()).toEqual(['Not approved yet', 'Goal', 'Design', 'Guarantees', 'Out of scope', 'Accepted limits', 'Acceptance criteria']);
  expect(within(region('Design')).getByRole('slider', { name: 'Folders, before and after' })).toBeVisible();
  openTab(/^Plan$/);
  expect(titles()).toEqual(['Not approved yet', 'In progress', 'Can start', 'Done']);
  expect(within(region('Can start')).getByRole('row', { name: /ND-27/ })).toBeVisible();
  expect(screen.queryByRole('article', { name: 'Text of the design' })).not.toBeInTheDocument();
});

it('says that a design without tickets has no plan yet', () => {
  open('#/designs/design-43');
  openTab(/^Plan$/);
  expect(screen.getByText('No plan yet.')).toBeVisible();
});

describe('approval', () => {
  const approval = () => within(screen.getByRole('region', { name: 'Approval' }));

  it('names every change since the approval and compares the two versions like two versions of a skill', () => {
    open('#/designs/design-28');
    expect(approval().getByRole('heading', { name: '6 changes since your approval' })).toBeVisible();
    expect(approval().getByText('The new test file has pounds and francs too.')).toBeVisible();
    expect(approval().getAllByText('No approval needed')).toHaveLength(3);

    click('Show changes');
    const comparison = within(screen.getByRole('region', { name: 'Comparison' }));
    expect(comparison.getByRole('combobox', { name: 'Compare with' })).toHaveTextContent('v2 · Approved');
    expect(comparison.getByText('A statement in euros, dollars or crowns imports without manual fixes.')).toBeVisible();
    expect(comparison.getByText('A statement in any of five currencies imports without manual fixes.')).toBeVisible();
  });

  it('shows the text of an earlier version, and leads back to the changes from there', () => {
    open('#/designs/design-28');
    openTab(/^Versions/);
    click(/^Version 1/);
    click('Show the text');
    expect(region('Goal')).toHaveTextContent('A statement in euros, dollars or crowns');
    expect(region('Design')).not.toHaveTextContent('copied to the clipboard');
    expect(region('Acceptance criteria')).toHaveTextContent('Transfers show the names of both accounts');

    click('Show changes');
    expect(screen.getByRole('heading', { name: 'Version 8' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Compare with' })).toHaveTextContent('v2 · Approved');
  });

  it('has nothing to show after an approval, until the next change', () => {
    open('#/designs/design-28');
    click('Approve');
    expect(screen.queryByRole('region', { name: 'Approval' })).not.toBeInTheDocument();
    expect(screen.getByText(/No changes since then/)).toBeVisible();

    click('Continue discussion');
    tell('Leave out Excel statements');
    expect(approval().getByRole('heading', { name: '1 change since your approval' })).toBeVisible();
    expect(region('Out of scope')).toHaveTextContent('Leave out Excel statements');
  });
});

it.each(['design-12', 'design-28', 'design-43'])('leaves the text of %s to the manager', (id) => {
  open(`#/designs/${id}`);
  expect(screen.queryByRole('button', { name: /^Edit|^New idea/ })).not.toBeInTheDocument();
});

describe('the discussion of an idea', () => {
  it('leaves an idea an idea until the manager has every answer, and then makes it a design to approve', () => {
    open('#/designs/design-43');
    click('Start discussion');
    expect(screen.getByRole('dialog', { name: 'Remind me about a statement I have not imported' })).toBeVisible();
    tell('I never miss a month.');
    tell('A note in the inbox on the third day of a month.');
    tell('The note comes only when the statement is missing.');
    expect(screen.getByRole('region', { name: 'Goal' })).toHaveTextContent('I never miss a month.');
    expect(region('Design')).toHaveTextContent(/The bank sends a statement every month.*A note in the inbox/);
    expect(screen.queryByText(/^Not approved yet/)).not.toBeInTheDocument();

    tell('Reminders by email');
    expect(screen.getByRole('heading', { name: 'Not approved yet' })).toBeVisible();
    tell('Починай');
    expect(screen.getByText('I started the work on design-43.')).toBeVisible();
  });

  it('keeps the answers when the user stops in the middle and comes back', () => {
    open('#/designs/design-43');
    click('Start discussion');
    tell('I never miss a month.');
    click('← Back to Designs');
    fireEvent.click(screen.getByRole('link', { name: /^Remind me/ }));
    click('Continue discussion');
    expect(within(screen.getByRole('dialog')).getByText('I never miss a month.')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Goal' })).toHaveTextContent('I never miss a month.');
  });

  it.each(['We do not need it', 'Скасуй цю ідею'])('cancels the idea after “%s” and a reason in plain words', (words) => {
    open('#/designs/design-43');
    click('Start discussion');
    tell(words);
    expect(screen.queryByRole('region', { name: 'Why it was cancelled' })).not.toBeInTheDocument();
    tell('The bank already reminds me.');
    expect(screen.getByRole('region', { name: 'Why it was cancelled' })).toHaveTextContent('The bank already reminds me.');
  });

  it('forgets the question about the reason after the idea was cancelled with the button and reopened', () => {
    open('#/designs/design-43');
    click('Start discussion');
    tell('We do not need it');
    click('Cancel design');
    const dialog = within(screen.getByRole('dialog', { name: /^Cancel/ }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Why it was cancelled' }), { target: { value: 'Later.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel design' }));
    click('Reopen');
    tell('I never miss a month.');
    expect(screen.queryByRole('region', { name: 'Why it was cancelled' })).not.toBeInTheDocument();
    expect(region('Goal')).toHaveTextContent('I never miss a month.');
  });

  it('takes an answer that only mentions cancelling as an answer', () => {
    open('#/designs/design-43');
    click('Start discussion');
    tell('I can cancel a reminder.');
    expect(region('Goal')).toHaveTextContent('I can cancel a reminder.');
  });

  it('goes on with the questions when the user decides to keep the idea', () => {
    open('#/designs/design-43');
    click('Start discussion');
    askSuggested('We do not need it');
    askSuggested('Keep it');
    tell('I never miss a month.');
    expect(screen.getByRole('region', { name: 'Goal' })).toHaveTextContent('I never miss a month.');
  });

  const discuss = (text: string) => {
    open('#/designs');
    click('New idea');
    const dialog = within(screen.getByRole('dialog', { name: 'New idea' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Title' }), { target: { value: 'Fast imports' } });
    fireEvent.change(dialog.getByRole('textbox', { name: 'A few lines' }), { target: { value: text } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create idea' }));
    click('Start discussion');
  };

  const TALK = {
    Goal: { ask: /What should be different for you/, answer: 'Keep imports fast.' },
    Design: { ask: /What do you see and do/, answer: 'I see a list.' },
    'Acceptance criteria': { ask: /How will we know that it works/, answer: 'It opens quickly.' },
    'Out of scope': { ask: /What should we leave out/, answer: 'Old files.' },
  };

  it.each<{ has: string; text: string; missing: (keyof typeof TALK)[] }>([
    { has: 'a goal', text: '## Goal\n\nFast', missing: ['Design', 'Acceptance criteria', 'Out of scope'] },
    { has: 'a goal and a design', text: '## Goal\n\nFast\n\n## Design\n\nA list', missing: ['Acceptance criteria', 'Out of scope'] },
    { has: 'criteria', text: '## Acceptance criteria\n\n- Fast', missing: ['Goal', 'Design', 'Out of scope'] },
    {
      has: 'criteria that are not a list',
      text: '## Acceptance criteria\n\nFast',
      missing: ['Goal', 'Design', 'Acceptance criteria', 'Out of scope'],
    },
  ])('asks only for what is missing when an idea already has $has, and writes every answer into its place', ({ text, missing }) => {
    discuss(text);
    const asked = () =>
      Object.values(TALK).map(({ ask }) => within(screen.getByRole('dialog', { name: 'Fast imports' })).queryAllByText(ask).length);
    for (const [index, section] of missing.entries()) {
      const { ask, answer } = TALK[section];
      expect(screen.getByText(ask)).toBeVisible();
      expect(asked().reduce((sum, times) => sum + times)).toBe(index + 1);
      tell(answer);
      expect(region(section)).toHaveTextContent(answer);
    }
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    openTab(/^Versions/);
    const history = within(screen.getByRole('region', { name: 'History' }));
    expect(history.getAllByText(/^Manager ·/)).toHaveLength(missing.length);
  });

  describe('of an idea that already has every section', () => {
    const FULL = '## Goal\n\nFast\n\n## Design\n\nA list\n\n## Out of scope\n\n- Old files\n\n## Acceptance criteria\n\n- Fast';

    it('writes the first message as a change', () => {
      discuss(FULL);
      tell('Leave out Excel statements');
      expect(region('Out of scope')).toHaveTextContent('Leave out Excel statements');
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });

    it('starts the work without the approval, and does not write the request into the text', () => {
      discuss(FULL);
      tell('Start work');
      expect(screen.getByText(/^I started the work on design-/)).toBeVisible();
      expect(region('Design')).not.toHaveTextContent('Start work');
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });
  });

  it('writes nothing after a message without words, and asks again', () => {
    open('#/designs/design-43');
    click('Start discussion');
    const chat = within(screen.getByRole('dialog'));
    tell('I never miss a month.');
    tell('A note in the inbox.');
    tell('- ');
    expect(chat.getByText(/^I can read only words here.*How will we know that it works/)).toBeVisible();
    tell('The note comes on the third day.');
    expect(region('Acceptance criteria')).toHaveTextContent('The note comes on the third day.');

    tell('We do not need it');
    tell('...');
    expect(screen.queryByRole('region', { name: 'Why it was cancelled' })).not.toBeInTheDocument();
    tell('The bank reminds me.');
    expect(region('Why it was cancelled')).toHaveTextContent('The bank reminds me.');
  });

  it('names the manager, and not the idea, as the author in the exported chat', () => {
    open('#/designs/design-43');
    click('Start discussion');
    tell('I never miss a month.');
    const link = screen.getByRole('link', { name: 'Export the conversation as Markdown' });
    const exported = decodeURIComponent(link.getAttribute('href') ?? '');
    expect(exported).toContain('# Remind me about a statement I have not imported');
    expect(exported).toContain('**Manager** ·');
    expect(exported).not.toContain('**Remind me');
  });

  it('opens the chat of the manager that already leads the design', () => {
    open('#/designs/design-28');
    click('Continue discussion');
    expect(screen.getByRole('dialog', { name: 'Statement import' })).toBeVisible();
  });
});

describe('the proofs of a design', () => {
  const criteria = () => within(region('Acceptance criteria'));

  it('shows a proof that waits under its criterion, and merges its run when it is accepted', () => {
    open('#/designs/design-28');
    const card = within(region('Mixed currencies'));
    fireEvent.click(card.getByRole('button', { name: 'Accept proof-5' }));
    expect(card.getByText('Proven')).toBeVisible();
    openTab(/^Plan$/);
    expect(row('GC-5').getByRole('img', { name: 'Done' })).toBeVisible();
    expect(region('In progress')).not.toHaveTextContent('GC-5');
  });

  it('does not merge a run with a conflict', () => {
    open('#/designs/design-28');
    const card = within(region('Account names in transfers'));
    expect(card.getByRole('slider', { name: 'Transfers, before and after' })).toBeVisible();
    expect(card.getByText('run-115 has a conflict')).toBeVisible();
    expect(card.queryByRole('button', { name: 'Accept proof-1' })).not.toBeInTheDocument();
    openTab(/^Plan$/);
    expect(row('GC-8').getByRole('img', { name: 'Needs you' })).toBeVisible();
  });

  it('keeps an accepted proof one click away', () => {
    open('#/designs/design-28');
    expect(screen.queryByRole('region', { name: 'Large statement' })).not.toBeInTheDocument();
    fireEvent.click(criteria().getByRole('button', { name: /^Done:\s*A file with 10,000 rows/ }));
    expect(region('Large statement')).toBeVisible();
    expect(within(region('Large statement')).getByRole('link', { name: 'GC-12' })).toBeVisible();
  });

  it('folds a proof that waits for you, and lets a criterion without a proof stay plain text', () => {
    open('#/designs/design-28');
    const waits = criteria().getByRole('button', { name: /^Ready for your review:\s*Transfers show the names/ });
    expect(waits).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(waits);
    expect(screen.queryByRole('region', { name: 'Account names in transfers' })).not.toBeInTheDocument();
    expect(criteria().queryByRole('button', { name: /The page works on a phone/ })).toBeNull();
  });

  it('lets the manager finish only after every proof is accepted, and open the design again', () => {
    open('#/designs/design-31');
    click('Continue discussion');
    tell('It is done');
    expect(screen.getByText('Not yet. 2 criteria have no accepted proof.')).toBeVisible();
    expect(region('Serious findings first')).toHaveTextContent('Already merged');
    expect(region('Report on a phone')).toHaveTextContent('Already merged');
    click('Accept proof-2');
    click('Accept proof-3');
    tell('It is done');
    expect(region('What turned out differently')).toHaveTextContent('The run asked what counts as long');

    tell('We forgot the colours');
    expect(screen.queryByRole('region', { name: 'What turned out differently' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel design' })).toBeVisible();
  });
});

it('keeps the reason of a cancelled idea, and brings the idea back', () => {
  open('#/designs/design-43');
  click('Cancel design');
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Why it was cancelled' }), { target: { value: 'The bank already reminds me.' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel design' }));
  expect(region('Why it was cancelled')).toHaveTextContent('The bank already reminds me.');
  click('Reopen');
  expect(screen.queryByRole('region', { name: 'Why it was cancelled' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start discussion' })).toBeVisible();
});

it('moves the text and the picture of an inbox note into the idea', () => {
  stubObjectUrls();
  open('#/inbox');
  const capture = screen.getByRole('textbox', { name: /^Capture/ });
  fireEvent.change(capture, { target: { value: 'Show the week as a strip' } });
  fireEvent.paste(capture, { clipboardData: { files: [new File(['png'], 'strip.png', { type: 'image/png' })] } });
  fireEvent.submit(capture);
  click('Turn "Show the week as a strip" into a design idea');
  click('Open idea');
  expect(heading('Show the week as a strip')).toBeVisible();
  const idea = within(screen.getByRole('article', { name: 'Text of the design' }));
  expect(idea.getByText('Show the week as a strip')).toBeVisible();
  expect(idea.getByRole('button', { name: 'Open strip.png' })).toBeVisible();
});

it('says so when there is no such design', () => {
  open('#/designs/design-999');
  expect(screen.getByText('There is no design design-999.')).toBeVisible();
});

it('leaves out a picture that does not exist, and shows the code of a picture as code', () => {
  open('#/designs');
  click('New idea');
  const dialog = within(screen.getByRole('dialog', { name: 'New idea' }));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Title' }), { target: { value: 'Pictures' } });
  const text = 'Before.\n\n![A picture](constructor)\n\n```md\n![Folders](folders)\n```\n\nAfter.';
  fireEvent.change(dialog.getByRole('textbox', { name: 'A few lines' }), { target: { value: text } });
  fireEvent.click(dialog.getByRole('button', { name: 'Create idea' }));
  const article = within(screen.getByRole('article', { name: 'Text of the design' }));
  expect(article.getByText('After.')).toBeVisible();
  expect(article.queryByRole('img')).not.toBeInTheDocument();
  expect(article.getByText('![Folders](folders)')).toBeVisible();
});

describe('the story of a design', () => {
  const story = () => within(screen.getByRole('group', { name: 'Story of the design' }));
  const details = () => within(screen.getByRole('region', { name: /^Details of/ }));
  const section = () => within(details().getByRole('region', { name: 'Design' }));

  it('leads from the design to its story, its board and its manager', () => {
    open('#/designs/design-34');
    expect(story().getByRole('link', { name: 'ND-25 Container Security & SQLite Hygiene' })).toHaveAttribute('href', '#/task/st-7');
    expect(story().getByRole('link', { name: 'ND-3 Prototype Refactor' })).toHaveAttribute('href', '#/boards/brd-1');
    expect(story().getByRole('link', { name: 'Run reliability' })).toBeVisible();
  });

  it('is chosen on the story, seen on its tasks, and removed on the story', () => {
    open('#/boards/brd-1');
    click('Modular Feature Architecture');
    const choice = () => section().getByRole('combobox', { name: 'Design of Modular Feature Architecture' });
    const offered = openList(choice())
      .getAllByRole('option')
      .map(({ textContent }) => textContent);
    expect(offered).toEqual(['Choose a design', 'design-38 Sort the inbox with the keyboard', 'design-41 Answer a run with a picture']);
    fireEvent.keyDown(choice(), { key: 'Escape' });
    chooseValue(choice(), 'design-38');
    expect(details().getByTitle('Remove design-38 first to change the type.')).toBeVisible();
    expect(details().queryByRole('combobox', { name: /^Type of/ })).toBeNull();

    click('Add Playwright visual smoke test');
    expect(section().getByText('of the story ND-4')).toBeVisible();
    expect(section().queryByRole('button', { name: /^Remove/ })).toBeNull();
    fireEvent.click(section().getByRole('link', { name: 'design-38 Sort the inbox with the keyboard' }));
    fireEvent.click(story().getByRole('link', { name: 'ND-4 Modular Feature Architecture' }));

    fireEvent.click(screen.getByRole('button', { name: 'Remove design-38 from ND-4' }));
    expect(screen.getByRole('combobox', { name: 'Design of Modular Feature Architecture' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: /^Type of/ })).toBeVisible();
  });

  it('is missing until somebody chooses the design', () => {
    open('#/designs/design-38');
    expect(story().getByText('No story yet')).toBeVisible();
    expect(story().queryByRole('link')).toBeNull();
    openTab(/^Plan$/);
    expect(screen.getByText('No plan yet.')).toBeVisible();
  });

  it('stays when the design is cancelled', () => {
    open('#/designs/design-34');
    click('Cancel design');
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Why it was cancelled' }), { target: { value: 'Later.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel design' }));
    expect(region('Why it was cancelled')).toHaveTextContent('Later.');
    expect(story().getByRole('link', { name: /^ND-25/ })).toBeVisible();
  });
});

describe('the status of a design', () => {
  const status = (name: string) => screen.getAllByText(name, { selector: '[data-tone]' }).length;

  it('becomes In progress when a task of its story starts, without the approval', () => {
    open('#/designs/design-34');
    expect(heading('Not approved yet', 2)).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: /^ND-25/ }));
    fireEvent.click(screen.getByRole('link', { name: /Audit container mount exclusions/ }));
    chooseValue(screen.getByRole('combobox', { name: /^Status of Audit/ }), 'doing');
    fireEvent.click(screen.getByRole('link', { name: /^design-34/ }));
    expect(status('In progress')).toBeGreaterThan(0);
    openTab(/^History/);
    expect(screen.getByText(/ND-27 was started/)).toBeVisible();
  });

  it('counts the missing proofs again after you accept one, and is implemented after the last', () => {
    open('#/designs/design-31');
    click('Mark as implemented');
    expect(screen.getByRole('alert')).toHaveTextContent('Not yet. 2 criteria have no accepted proof.');
    click('Accept proof-2');
    expect(screen.getByRole('alert')).toHaveTextContent('Not yet. 1 criterion has no accepted proof.');
    click('Accept proof-3');
    expect(screen.queryByRole('alert')).toBeNull();
    click('Mark as implemented');
    expect(status('Implemented')).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Mark as implemented' })).toBeNull();
  });

  it('is changed with the buttons, and says why the design is not implemented yet', () => {
    open('#/designs/design-34');
    click('Start work');
    click('Mark as implemented');
    expect(screen.getByRole('alert')).toHaveTextContent(/^Not yet\. .*no accepted proof\.$/);
    expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mark as implemented' })).toBeVisible();
  });
});

describe('the mentions of a design', () => {
  const mentions = () => within(region('Mentioned in'));

  it('lead to every ticket and design that names it, and back from there', () => {
    open('#/designs/design-12');
    fireEvent.click(mentions().getByRole('link', { name: 'design-41 Answer a run with a picture' }));
    fireEvent.click(within(screen.getByRole('article', { name: 'Text of the design' })).getByRole('link', { name: 'design-12' }));
    fireEvent.click(mentions().getByRole('link', { name: 'ND-18 Inline reply box for waiting_input runs' }));
    fireEvent.click(within(region('Description')).getByRole('link', { name: 'design-12' }));
    fireEvent.click(mentions().getByRole('link', { name: 'ND-19 Quick capture form in top bar' }));
    fireEvent.click(within(screen.getByRole('list', { name: 'Comments' })).getByRole('link', { name: 'design-12' }));
    expect(heading('Reply to a run from the inbox')).toBeVisible();
  });

  it('follow the latest text, and leave an unknown id as plain text', () => {
    open('#/task/tsk-12');
    const write = (text: string) => {
      click('Edit description');
      fireEvent.change(screen.getByRole('textbox', { name: 'Description text' }), { target: { value: text } });
      click('Save');
    };
    write('Like design-38, not like design-999.');
    expect(within(region('Description')).queryByRole('link', { name: 'design-999' })).toBeNull();
    fireEvent.click(within(region('Description')).getByRole('link', { name: 'design-38' }));
    fireEvent.click(mentions().getByRole('link', { name: /^ND-18/ }));
    write('On its own.');
    fireEvent.click(within(region('Design')).getByRole('link', { name: /^design-12/ }));
    expect(mentions().queryByRole('link', { name: /^ND-18/ })).toBeNull();
    expect(mentions().getByRole('link', { name: /^ND-19/ })).toBeVisible();
  });
});
