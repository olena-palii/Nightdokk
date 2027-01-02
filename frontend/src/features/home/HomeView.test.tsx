import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';
import { ALWAYS_YOU } from '@/test/alwaysYou';

const list = (name: RegExp) => within(screen.getByRole('region', { name }));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const returnBy = async (action: () => void) => {
  const moved = new Promise<void>((resolve) => {
    const arrived = () => {
      if (window.location.hash !== '#/home') return;
      window.removeEventListener('popstate', arrived);
      resolve();
    };
    window.addEventListener('popstate', arrived);
  });
  action();
  await act(async () => {
    await moved;
  });
};
const go = (hash: string) => {
  window.location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
};
const leadOption = (name: string) => {
  const launcher = screen.getByRole('button', { name: /^Open .* lead$/ });
  if (launcher.getAttribute('aria-expanded') === 'false') fireEvent.click(launcher);
  const list = screen.getByRole('combobox', { name: 'Manager to talk to' });
  list.focus();
  fireEvent.click(list);
  const option = screen.getAllByRole('option').find(({ textContent }) => textContent.startsWith(`${name} lead`));
  if (!option) throw new Error(`No lead of ${name}`);
  return option;
};
const chooseLead = (name: string) => fireEvent.click(leadOption(name));

describe('Home', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '#/home';
  });

  it('lists what needs you, what is done and what works, in this order', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent)).toEqual([
      'Needs you · 4',
      'Done · 15 new',
      expect.stringMatching(/^Working · /),
    ]);
    expect(
      list(/^Needs you/)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual([
      'Answer: A container sees only the folders it needs',
      'Read: Sort the inbox with the keyboard',
      'Answer: 5 questions of Run reliability',
      'Answer: May the agent push the review fix of the hover colors? of Nightdokk lead',
      'See result: Move the run filters into one menu',
    ]);
  });

  it('says a manager still checks a finished run that only you may approve, and lets you approve it at once', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(list(/^Needs you/).getByText('Manager is checking ·')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Needs you · 4' })).toBeVisible();
    expect(list(/^Needs you/).getAllByRole('listitem')).toHaveLength(5);
    press('See result: Move the run filters into one menu');
    expect(screen.getByRole('button', { name: /^Approve & merge/ })).toBeEnabled();
  });

  it('opens one row for each manager to show its tasks', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(screen.queryByText('Split the run store into slices')).not.toBeInTheDocument();
    expect(list(/^Done/).getByRole('button', { name: 'Run reliability, 12 tasks' })).toBeVisible();
    press('Nightdokk lead, 3 small tasks');
    expect(list(/^Done/).getByRole('button', { name: 'Split the run store into slices' })).toBeVisible();
  });

  it('takes one finished task, or all of a manager, off Home with Got it', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Nightdokk lead, 3 small tasks');
    press('Got it: Split the run store into slices');
    expect(screen.queryByText('Split the run store into slices')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Done · 14 new' })).toBeVisible();
    press('Got it: all of Run reliability');
    expect(screen.getByRole('heading', { name: 'Done · 2 new' })).toBeVisible();
    go('#/boards/brd-small-nd');
    expect(screen.getByRole('group', { name: 'Split the run store into slices' })).toBeVisible();
  });

  it('opens the report of finished work, and drops its row once you approve it', async () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('See result: Move the run filters into one menu');
    const pane = within(screen.getByRole('region', { name: 'Move the run filters into one menu' }));
    expect(pane.getByRole('article', { name: 'Agent report' })).toBeVisible();
    expect(pane.getByRole('button', { name: 'Request changes' })).toBeDisabled();
    await returnBy(() => fireEvent.click(pane.getByRole('button', { name: 'Approve & merge' })));
    expect(screen.queryByRole('article', { name: 'Agent report' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Needs you · 4' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Done · 16 new' })).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Answer: May the agent push the review fix of the hover colors? of Nightdokk lead' }),
    ).toHaveFocus();
  });

  it('keeps a change request you typed when you close the report and open it again', async () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('See result: Move the run filters into one menu');
    fireEvent.change(screen.getByRole('textbox', { name: 'Review comment' }), { target: { value: 'Add the dialogs' } });
    await returnBy(() => press('Close'));
    expect(screen.queryByRole('textbox', { name: 'Review comment' })).not.toBeInTheDocument();
    press('See result: Move the run filters into one menu');
    expect(screen.getByRole('textbox', { name: 'Review comment' })).toHaveValue('Add the dialogs');
  });

  it('sends the answer to the question of the project lead and drops the row', async () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Answer: May the agent push the review fix of the hover colors? of Nightdokk lead');
    press(/Yes, push it/);
    await returnBy(() => press('Send 1 answer'));
    expect(screen.getByRole('heading', { name: 'Needs you · 3' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /review fix of the hover colors/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'See result: Move the run filters into one menu' })).toHaveFocus();
  });

  it('keeps the other questions open after you send one of five', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Answer: 5 questions of Run reliability');
    press(/After 30 days/);
    press('Send 1 answer');
    expect(screen.getByRole('region', { name: /Run reliability · 4 questions/ })).toBeVisible();
  });

  it('opens the report of a finished task, and Escape returns to its row', async () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Nightdokk lead, 3 small tasks');
    press('Write the how-to for adding a project');
    expect(screen.getByRole('region', { name: 'Write the how-to for adding a project' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
    await returnBy(() => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }));
    expect(screen.queryByRole('region', { name: 'Write the how-to for adding a project' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Write the how-to for adding a project' })).toHaveFocus();
  });

  it('lists the project of the lead you choose, and offers only leads', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    chooseLead('GrandCapital');
    expect(screen.queryByRole('button', { name: 'See result: Move the run filters into one menu' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'GrandCapital lead' })).toBeVisible();
    fireEvent.click(screen.getByRole('combobox', { name: 'Manager to talk to' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('Nightdokk lead'),
      expect.stringContaining('GrandCapital lead'),
      expect.stringContaining('OrbitAudio lead'),
    ]);
  });

  it('opens the manager of the page again after you leave Home', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    chooseLead('GrandCapital');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Designs' }));
    expect(screen.getByRole('button', { name: 'Open Statement import · Manager' })).toBeVisible();
  });

  it('keeps the chat open when another lead chosen over a report closes it', async () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('See result: Move the run filters into one menu');
    const option = leadOption('GrandCapital');
    await returnBy(() => fireEvent.click(option));
    expect(screen.queryByRole('article', { name: 'Agent report' })).not.toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: 'GrandCapital lead' });
    expect(dialog).toBeVisible();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('closes the report of a finished task when you choose another lead', async () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Nightdokk lead, 3 small tasks');
    press('Write the how-to for adding a project');
    const option = leadOption('GrandCapital');
    await returnBy(() => fireEvent.click(option));
    expect(screen.queryByRole('region', { name: 'Write the how-to for adding a project' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'GrandCapital lead' })).toContainElement(document.activeElement as HTMLElement);
  });

  it('keeps the open report in Back history when you open a task from beside it', () => {
    window.location.hash = '#/home/report/run-075';
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Nightdokk lead, 2 queued, 1 failed');
    press('Warn when the disk is almost full');
    expect(screen.getByRole('button', { name: '← Back to Home' })).toBeVisible();
  });

  it('counts the tasks of a manager by state, and shows the state of each task in this order', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(list(/^Working/).getByRole('button', { name: 'Run reliability, 2 running' })).toBeVisible();
    press('Nightdokk lead, 2 queued, 1 failed');
    expect(
      list(/^Working/)
        .getAllByRole('img')
        .map((icon) => icon.getAttribute('aria-label')),
    ).toEqual(['Queued', 'Queued', 'Failed']);
  });

  it('shows a task that asks you in Needs you, and not in Working', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(
      list(/^Needs you/).getByRole('button', { name: 'Answer: May the agent push the review fix of the hover colors? of Nightdokk lead' }),
    ).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Working · 5' })).toBeVisible();
    press('Nightdokk lead, 2 queued, 1 failed');
    expect(list(/^Working/).getByRole('button', { name: 'Warn when the disk is almost full' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Unify hover colors on secondary buttons' })).not.toBeInTheDocument();
  });

  it('links each open panel to where it comes from', () => {
    window.location.hash = '#/home/report/run-075';
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(screen.getByRole('link', { name: 'Open run' })).toHaveAttribute('href', '#/run/run-075');
    go('#/home/questions/lead-nightdokk');
    expect(screen.getByRole('link', { name: 'Open manager' })).toHaveAttribute('href', '#/manager/lead-nightdokk/overview');
    go('#/home/design/design-34');
    expect(screen.getByRole('link', { name: 'Open page' })).toHaveAttribute('href', '#/designs/design-34');
    go('#/manager/lead-nightdokk/overview');
    expect(screen.getByRole('heading', { name: 'Nightdokk lead' })).toBeVisible();
  });

  it('says No review instead of rounds of review for a run that no step read', () => {
    window.location.hash = '#/home/report/run-116';
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(screen.getByText('Report · checks passed · No review')).toBeVisible();
  });

  it('offers on the page of a project lead only what works for a lead', () => {
    window.location.hash = '#/manager/lead-nightdokk/settings';
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(screen.getByRole('tab', { name: 'Log' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Plan' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Change the emoji/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Archive the manager' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /name/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Who approves finished work')).not.toBeInTheDocument();
  });

  it('opens a design in the panel, and drops its row once you approve it there', async () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Read: Sort the inbox with the keyboard');
    expect(window.location.hash).toBe('#/home/design/design-38');
    const pane = within(screen.getByRole('region', { name: 'Sort the inbox with the keyboard' }));
    expect(pane.getByRole('article', { name: 'Text of the design' })).toBeVisible();
    await returnBy(() => fireEvent.click(pane.getByRole('button', { name: 'Approve' })));
    expect(screen.getByRole('heading', { name: 'Needs you · 3' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Answer: 5 questions of Run reliability' })).toHaveFocus();
  });

  it('opens the discussion of a design without a second chat button', () => {
    window.location.hash = '#/home/design/design-34';
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Continue discussion');
    expect(screen.getByRole('dialog', { name: 'Run reliability' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Open Run reliability' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Nightdokk lead' })).toBeVisible();
  });

  it('opens the task of work that still goes on', () => {
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    press('Nightdokk lead, 2 queued, 1 failed');
    press('Warn when the disk is almost full');
    expect(window.location.hash).toMatch(/^#\/task\/tsk-78/);
    expect(screen.getByRole('heading', { name: /Warn when the disk is almost full/ })).toBeVisible();
  });

  it('calls the manager of Notes by a name that fits the page', () => {
    window.location.hash = '#/notes';
    render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
    expect(screen.getByRole('button', { name: 'Open Documentation · Manager' })).toBeVisible();
  });
});
