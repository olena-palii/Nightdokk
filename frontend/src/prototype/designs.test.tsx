import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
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
const heading = (name: string) => screen.getByRole('heading', { level: 1, name });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('the list of designs', () => {
  it('filters by status, by having no manager and by id', () => {
    open('#/designs');
    expect(listed()).toHaveLength(11);

    chooseValue(filter('Manager'), 'none');
    openTab(/^Cancelled/);
    expect(listed()).toEqual(['A separate app for the phone']);

    openTab(/^All/);
    chooseValue(filter('Manager'), 'any');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search designs' }), { target: { value: 'note-23' } });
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
    expect(row('note-31').getByText('23:20')).toBeVisible();
    expect(listed().slice(0, 2)).toEqual(['Show the review report as a checklist', 'One chime for a burst of notifications']);
  });

  it('names the status of a design and says in short what waits for the user', () => {
    open('#/designs');
    expect(row('note-28').getByRole('img', { name: 'In progress' })).toBeVisible();
    expect(row('note-28').getByText('6 changes').parentElement).toHaveAttribute('data-tone', 'attention');
    expect(row('note-28').getByText('6 changes since your approval')).toBeInTheDocument();
    expect(row('note-31').getByText('1 change').parentElement).toHaveAttribute('data-tone', 'quiet');
    expect(row('note-34').getByText('To approve')).toBeVisible();
    expect(row('note-38').queryByText(/change|approve/)).not.toBeInTheDocument();
  });

  it('keeps the tab while the user looks at a design and comes back', async () => {
    open('#/designs');
    openTab(/^Cancelled/);
    fireEvent.click(screen.getByRole('row', { name: /note-20/ }));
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
    expect(window.location.hash).toBe('#/designs/note-44');
    expect(screen.getByRole('article', { name: 'Text of the design' })).toHaveTextContent('No sounds at night.');

    await pressBack('← Back to Designs');
    expect(heading('Designs')).toBeVisible();
    expect(listed()).toContain('Quiet hours');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

it('links designs that mention each other, both ways', () => {
  open('#/designs/note-12');
  fireEvent.click(screen.getByRole('link', { name: 'note-41' }));
  expect(heading('Answer a run with a picture')).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: 'note-12' }));
  expect(heading('Reply to a run from the inbox')).toBeVisible();
});

const region = (name: string) => screen.getByRole('region', { name });
const titles = () => screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);

it('reads as one document that ends with the criteria, and then shows the plan', () => {
  open('#/designs/note-34');
  expect(titles()).toEqual([
    'Not approved yet',
    'Goal',
    'Design',
    'Guarantees',
    'Out of scope',
    'Accepted limits',
    'Acceptance criteria',
    'Wave 1',
  ]);
  expect(within(region('Design')).getByRole('slider', { name: 'Folders, before and after' })).toBeVisible();
  expect(within(region('Wave 1')).getByRole('img', { name: 'Not started' })).toBeVisible();
});

describe('approval', () => {
  const approval = () => within(screen.getByRole('region', { name: 'Approval' }));

  it('names every change since the approval and compares the two versions like two versions of a skill', () => {
    open('#/designs/note-28');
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
    open('#/designs/note-28');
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

  it('has nothing to show after an approval', () => {
    open('#/designs/note-28');
    click('Approve');
    expect(screen.queryByRole('region', { name: 'Approval' })).not.toBeInTheDocument();
    expect(screen.getByText(/No changes since then/)).toBeVisible();
  });
});

describe('the proofs of a design', () => {
  const criteria = () => within(region('Acceptance criteria'));

  it('shows a proof that waits under its criterion, and merges its run when it is accepted', () => {
    open('#/designs/note-28');
    const card = within(region('Mixed currencies'));
    fireEvent.click(card.getByRole('button', { name: 'Accept proof-5' }));
    expect(card.getByText('Proven')).toBeVisible();
    const row = within(screen.getByRole('row', { name: /GC-5/ }));
    expect(row.getByRole('img', { name: 'Done' })).toBeVisible();
  });

  it('does not merge a run with a conflict', () => {
    open('#/designs/note-28');
    const card = within(region('Account names in transfers'));
    expect(card.getByRole('slider', { name: 'Transfers, before and after' })).toBeVisible();
    expect(card.getByText('run-115 has a conflict')).toBeVisible();
    expect(card.queryByRole('button', { name: 'Accept proof-1' })).not.toBeInTheDocument();
    expect(row('GC-8').getByRole('img', { name: 'Needs you' })).toBeVisible();
  });

  it('keeps an accepted proof one click away', () => {
    open('#/designs/note-28');
    expect(screen.queryByRole('region', { name: 'Large statement' })).not.toBeInTheDocument();
    fireEvent.click(criteria().getByRole('button', { name: /^Done:\s*A file with 10,000 rows/ }));
    expect(region('Large statement')).toBeVisible();
    expect(within(region('Large statement')).getByRole('link', { name: 'GC-12' })).toBeVisible();
  });

  it('folds a proof that waits for you, and lets a criterion without a proof stay plain text', () => {
    open('#/designs/note-28');
    const waits = criteria().getByRole('button', { name: /^Ready for your review:\s*Transfers show the names/ });
    expect(waits).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(waits);
    expect(screen.queryByRole('region', { name: 'Account names in transfers' })).not.toBeInTheDocument();
    expect(criteria().queryByRole('button', { name: /The page works on a phone/ })).toBeNull();
  });
});

it('says at the end why a design was cancelled or what turned out differently', () => {
  open('#/designs/note-17');
  expect(region('Why it was cancelled')).toHaveTextContent('Banks write the same merchant in too many ways.');
});

it('says so when there is no such design', () => {
  open('#/designs/note-999');
  expect(screen.getByText('There is no design note-999.')).toBeVisible();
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
