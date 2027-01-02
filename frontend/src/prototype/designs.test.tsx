import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pressBack } from '@/test/pressBack';
import { chooseValue, openList } from '@/test/select';
import { PrototypeApp } from './PrototypeShell';
import { ALWAYS_YOU } from '@/test/alwaysYou';

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
}

const click = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const listed = () =>
  within(screen.getByRole('table'))
    .getAllByRole('link')
    .map((link) => link.textContent);
const openTab = (name: RegExp) => {
  fireEvent.click(screen.getAllByRole('tab', { name }).at(-1) as HTMLElement);
};
const expectDesign = (id: string) => {
  expect(screen.getByRole('tab', { name: 'Design' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByText(id, { selector: 'span' }).length).toBeGreaterThan(0);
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
  it('filters by state, by having no manager and by id', () => {
    open('#/designs');
    expect(listed()).toHaveLength(11);

    chooseValue(filter('Manager'), 'none');
    openTab(/^Draft/);
    expect(listed()).toEqual(['Answer a run with a picture', 'A separate app for the phone']);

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
    expect(columns()).toEqual(['State', 'ID', 'Design', 'Manager', 'Time']);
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
    expect(days).toEqual(['Today 13 Dec', 'Yesterday 12 Dec', 'Tuesday 8 Dec', 'Monday 7 Dec', 'Saturday 5 Dec', 'Saturday 21 Nov']);
    expect(row('design-31').getByText('23:20')).toBeVisible();
    expect(listed().slice(0, 2)).toEqual(['Show the review report as a checklist', 'One chime for a burst of notifications']);
  });

  it('names the state of a design and says in short what waits for the user', () => {
    open('#/designs');
    expect(row('design-28').getByRole('img', { name: 'Waits for you' })).toBeVisible();
    expect(row('design-43').getByRole('img', { name: 'Draft' })).toBeVisible();
    expect(row('design-37').getByRole('img', { name: 'Approved' })).toBeVisible();
    expect(row('design-28').getByText('6 changes').parentElement).toHaveAttribute('data-tone', 'attention');
    expect(row('design-28').getByText('6 changes since your approval')).toBeInTheDocument();
    expect(row('design-31').getByText('1 change').parentElement).toHaveAttribute('data-tone', 'quiet');
    expect(row('design-34').getByText('2 questions')).toBeVisible();
    expect(row('design-38').getByText('To approve')).toBeVisible();
    expect(row('design-37').getByText('Approved by you')).toBeInTheDocument();
    expect(row('design-37').queryByText(/change|question/)).not.toBeInTheDocument();
  });

  it('keeps the tab while the user looks at a design and comes back', async () => {
    open('#/designs');
    openTab(/^Draft/);
    const drafts = listed();
    fireEvent.click(screen.getByRole('row', { name: /design-20/ }));
    expect(heading('A separate app for the phone')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Design' })).toHaveAttribute('aria-selected', 'true');
    await pressBack('← Back to Designs');
    expect(listed()).toEqual(drafts);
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
    expect(screen.getByRole('tablist', { name: 'Parts of the ticket' })).toBeVisible();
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
    expectDesign('design-28');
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
    expectDesign('design-12');
    expect(screen.queryByRole('region', { name: /^Details of/ })).not.toBeInTheDocument();
  });
});

const region = (name: string) => screen.getByRole('region', { name });
const titles = () => screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);

it('reads as one document that ends with the criteria, and shows the plan on its own tab', () => {
  open('#/designs/design-34');
  expect(titles()).toEqual(['Goal', 'Why', 'Words', 'The folders of a run', 'One more folder', 'Risks', 'Limitations', 'Done when']);
  fireEvent.click(within(region('The folders of a run')).getByRole('button', { name: 'Make the picture Folders large' }));
  expect(within(screen.getByRole('dialog', { name: 'Folders' })).getByRole('slider', { name: 'Folders, before and after' })).toBeVisible();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  openTab(/^Plan$/);
  expect(titles()).toEqual(['In progress', 'Can start', 'Done']);
  expect(within(region('Can start')).getByRole('row', { name: /ND-27/ })).toBeVisible();
  expect(screen.queryByRole('article', { name: 'Text of the design' })).not.toBeInTheDocument();
});

it('lists a story without tasks in the plan of its design itself', () => {
  open('#/designs/design-43');
  openTab(/^Plan$/);
  expect(screen.getByRole('row', { name: /GC-22/ })).toBeVisible();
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
    expect(region('Done when')).toHaveTextContent('Transfers show the names of both accounts');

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
    expect(screen.getByRole('dialog', { name: 'Statement import' })).toBeVisible();
    tell('I never miss a month.');
    tell('A note in the inbox on the third day of a month.');
    tell('The note comes only when the statement is missing.');
    expect(screen.getByRole('region', { name: 'Goal' })).toHaveTextContent('I never miss a month.');
    expect(region('Design')).toHaveTextContent(/The bank sends a statement every month.*A note in the inbox/);
    expect(screen.queryByText(/^Not approved yet/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();

    tell('Reminders by email');
    expect(screen.getByRole('heading', { name: 'Not approved yet' })).toBeVisible();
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

  it.each(['We do not need it', 'Скасуй цю ідею'])('leaves “%s” to the story, and writes nothing', (words) => {
    open('#/designs/design-43');
    click('Start discussion');
    tell(words);
    expect(screen.getByText('You start, finish or close the story, not the design. I changed nothing.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Goal' })).not.toBeInTheDocument();
    tell('I never miss a month.');
    expect(region('Goal')).toHaveTextContent('I never miss a month.');
  });

  it('takes an answer that only mentions cancelling as an answer', () => {
    open('#/designs/design-43');
    click('Start discussion');
    tell('I can cancel a reminder.');
    expect(region('Goal')).toHaveTextContent('I can cancel a reminder.');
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
    'Done when': { ask: /How will we know that it works/, answer: 'It opens quickly.' },
    'Out of scope': { ask: /What should we leave out/, answer: 'Old files.' },
  };

  it.each<{ has: string; text: string; missing: (keyof typeof TALK)[] }>([
    { has: 'a goal', text: '## Goal\n\nFast', missing: ['Design', 'Done when', 'Out of scope'] },
    { has: 'a goal and a design', text: '## Goal\n\nFast\n\n## Design\n\nA list', missing: ['Done when', 'Out of scope'] },
    { has: 'criteria', text: '## Done when\n\n- Fast', missing: ['Goal', 'Design', 'Out of scope'] },
    {
      has: 'criteria that are not a list',
      text: '## Done when\n\nFast',
      missing: ['Goal', 'Design', 'Done when', 'Out of scope'],
    },
  ])('asks only for what is missing when an idea already has $has, and writes every answer into its place', ({ text, missing }) => {
    discuss(text);
    const asked = () => Object.values(TALK).map(({ ask }) => within(screen.getByRole('dialog')).queryAllByText(ask).length);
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
    expect(history.getAllByText(/^Run reliability ·/)).toHaveLength(missing.length);
  });

  describe('of an idea that already has every section', () => {
    const FULL = '## Goal\n\nFast\n\n## Design\n\nA list\n\n## Out of scope\n\n- Old files\n\n## Done when\n\n- Fast';

    it('writes the first message as a change', () => {
      discuss(FULL);
      tell('Leave out Excel statements');
      expect(region('Out of scope')).toHaveTextContent('Leave out Excel statements');
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });

    it('does not write a request to start the work into the text', () => {
      discuss(FULL);
      tell('Start work');
      expect(screen.getByText(/^You start, finish or close the story/)).toBeVisible();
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
    expect(region('Done when')).toHaveTextContent('The note comes on the third day.');
  });

  it('names the manager, and not the idea, as the author in the exported chat', () => {
    open('#/designs/design-43');
    click('Start discussion');
    tell('I never miss a month.');
    const link = screen.getByRole('link', { name: 'Export the conversation as Markdown' });
    const exported = decodeURIComponent(link.getAttribute('href') ?? '');
    expect(exported).toContain('# Statement import');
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
  const points = () => within(region('Done when'));
  const point = (text: RegExp) => within(points().getByText(text).closest('li') as HTMLElement);
  const approveRun103 = async () => {
    fireEvent.click(point(/A row with two currencies/).getByRole('link', { name: 'run-103' }));
    click('Request changes');
    click('Approve & merge');
    await pressBack(/^← Back/);
    openTab(/^Text$/);
  };

  it('shows under each point the proof of its run, and whether it is accepted', () => {
    open('#/designs/design-28');
    openTab(/^Text$/);
    const large = point(/A file with 10,000 rows/);
    expect(large.getByRole('table')).toHaveTextContent('40,000');
    expect(large.getByRole('link', { name: 'run-082' })).toBeVisible();
    expect(large.getByText('Accepted')).toBeVisible();
    expect(point(/Transfers show the names/).getByText('Waits for the manager')).toBeVisible();
    expect(point(/The page works on a phone/).queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
  });

  it('accepts a proof when its run is approved', async () => {
    open('#/designs/design-28');
    openTab(/^Text$/);
    expect(point(/A row with two currencies/).getByText('Waits for the manager')).toBeVisible();
    await approveRun103();
    expect(point(/A row with two currencies/).getByText('Accepted')).toBeVisible();
  });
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

  it('leads from the design on Home to its story, its board and its manager', () => {
    open('#/home/design/design-34');
    expect(story().getByRole('link', { name: 'ND-25 Container Security & SQLite Hygiene' })).toHaveAttribute('href', '#/task/st-7');
    expect(story().getByRole('link', { name: 'ND-3 Prototype Refactor' })).toHaveAttribute('href', '#/boards/brd-1');
    expect(story().getByRole('link', { name: 'Run reliability' })).toBeVisible();
  });

  it('is the tab Design of its story, with its own link', () => {
    open('#/task/st-7');
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    openTab(/^Design$/);
    expect(region('Done when')).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Story of the design' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue discussion' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^(Cancel design|Mark as implemented|Start work)/ })).not.toBeInTheDocument();
  });

  it('is on the tasks of the story as a link to the story', () => {
    open('#/boards/brd-1');
    click('Audit container mount exclusions');
    expect(section().getByText('of the story ND-25')).toBeVisible();
    fireEvent.click(section().getByRole('link', { name: /^design-34/ }));
    expectDesign('design-34');
  });

  it('is written from a story that has none', async () => {
    open('#/boards/brd-1');
    click('Modular Feature Architecture');
    fireEvent.click(section().getByRole('button', { name: 'Write a design' }));
    expect(window.location.hash).toBe('#/designs/design-44');
    expect(await screen.findByRole('button', { name: 'Start discussion' })).toBeVisible();
  });

  it('does not change once the story is done', () => {
    open('#/designs/design-38');
    expect(screen.getByRole('region', { name: 'Approval' })).toBeVisible();
    openTab(/^Overview$/);
    chooseValue(screen.getByRole('combobox', { name: /^Status of Sort the inbox/ }), 'done');
    openTab(/^Design$/);
    expect(screen.queryByRole('region', { name: 'Approval' })).not.toBeInTheDocument();
    click('Start discussion');
    tell('Leave out Excel statements');
    expect(screen.getByText('The story of design-38 is done, so I do not change its text.')).toBeVisible();
  });

  it('keeps the answers of the user in the history of the story', () => {
    open('#/designs/design-34');
    openTab(/^Questions/);
    fireEvent.click(screen.getByRole('button', { name: /No, only the project it works on/ }));
    fireEvent.click(screen.getByRole('button', { name: /It asks you/ }));
    click('Send 2 answers');
    openTab(/^History/);
    expect(within(screen.getByRole('list', { name: 'Your answers' })).getAllByRole('listitem')).toHaveLength(2);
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
    expectDesign('design-12');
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
