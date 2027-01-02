import type { Page } from '@playwright/test';
import type { Transition } from './back';

const button = (name: string | RegExp) => (page: Page) => page.getByRole('button', { name });
const link = (name: string | RegExp) => (page: Page) => page.getByRole('link', { name });
const exactButton = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true });

const SETUP = /^← Back to (Agent|Manager) setup$/;

export const backTransitions: Transition[] = [
  {
    from: 'home',
    open: (page) => page.getByRole('button', { name: 'Nightdokk lead, 2 queued, 1 failed' }).click(),
    leave: exactButton('Warn when the disk is almost full'),
    to: 'task',
    back: 'Home',
  },
  { from: 'home', leave: exactButton('Setup'), to: 'project-setup', back: 'Home' },
  { from: 'home/design/design-34', leave: link('Open page'), to: 'designs', back: 'Home' },
  { from: 'home/report/run-075', leave: link('Open run'), to: 'run', back: 'Home' },
  { from: 'home/questions/run-reliability', leave: link('Open manager'), to: 'manager', back: 'Home' },
  { from: 'runs/orchestrators', leave: button(/^#\d+$/), to: 'run', back: 'Runs' },
  { from: 'runs/orchestrators/run-104/overview', leave: button('Full view'), to: 'run', back: 'Runs' },
  {
    from: 'runs/orchestrators/run-104/effort',
    open: (page) =>
      page
        .getByText(/^Skills · /)
        .first()
        .click(),
    leave: link('design-review v1'),
    to: 'library',
    back: 'Runs',
  },
  { from: 'sessions/active/session-104/chat', leave: button('run-103'), to: 'run', back: 'Sessions' },
  { from: 'run/run-103/effort', leave: link('session-104'), to: 'run', back: 'Run' },
  {
    from: 'run/session-104',
    leave: (page: Page) => page.locator('.run-head-bar').getByRole('link', { name: 'run-103' }),
    to: 'run',
    back: 'Run',
  },
  { from: 'sessions/archived/desk-2c18/chat', leave: button('Full view'), to: 'run', back: 'Sessions' },
  {
    from: 'sessions/active',
    open: (page) => page.locator('tr[aria-selected]').last().click(),
    leave: button('Full view'),
    to: 'run',
    back: 'Sessions',
  },
  { from: 'boards/brd-1', leave: button('REPORT.md'), to: 'run', back: 'Boards' },
  { from: 'history', leave: button(/^Open run-/), to: 'run', back: 'Project history' },
  { from: 'history/rollbacks', leave: link('Low cost'), to: 'stages', back: 'Project history' },
  { from: 'statistics/profiles', leave: link('Low cost'), to: 'stages', back: 'Statistics' },
  {
    from: 'statistics/profiles',
    open: async (page) => {
      const compare = page.getByRole('button', { name: 'Compare', exact: true });
      await compare.first().click();
      await compare.first().click();
      await page.getByRole('region', { name: / against / }).waitFor();
    },
    leave: link('Low cost'),
    to: 'stages',
    back: 'Statistics',
  },
  { from: 'statistics/definitions', leave: link('test-suite'), to: 'library', back: 'Statistics' },
  { from: 'statistics/reviews', leave: link('Standard'), to: 'stages', back: 'Statistics' },
  { from: 'issues/issues', leave: button(/^run-\d+$/), to: 'run', back: 'Issues' },
  { from: 'issues/issues/ui-tokens', leave: button('Is it being prevented?'), to: 'issues', back: 'Issues' },
  { from: 'issues/tags', leave: button('Report for ui-tokens'), to: 'issues', back: 'Prevention' },
  { from: 'issues/tags/ui-tokens', leave: link('design-review'), to: 'library', back: 'Prevention report' },
  { from: 'issues/tags/ui-tokens', leave: button(/^Strict ESLint/), to: 'experiments', back: 'Prevention report' },
  { from: 'library', leave: link('planner'), to: 'library', back: 'Agents & Skills' },
  {
    from: 'library/design-review/v1',
    open: (page) => page.getByText(/Runs using v1/).click(),
    leave: button('run-104'),
    to: 'run',
    back: 'Agents & Skills',
  },
  { from: 'stages', leave: button(/^Run agent/), to: 'stages', back: SETUP },
  { from: 'stages', leave: link('coder'), to: 'library', back: SETUP },
  { from: 'stages', leave: button('Edit Diff & risk summary'), to: 'stages', back: SETUP },
  { from: 'stages/profile/Low%20cost', leave: button(/^Run agent/), to: 'stages', back: SETUP },
  {
    from: 'notes/note-7',
    leave: (page) => page.getByRole('list', { name: 'Attached runs' }).getByRole('button').first(),
    to: 'run',
    back: 'Notes',
  },
  { from: 'stages/work', leave: link(/^View agent: coder/), to: 'library', back: 'Agent setup' },
  {
    from: 'run/run-104/effort',
    open: (page) =>
      page
        .getByText(/^Skills · /)
        .first()
        .click(),
    leave: link('design-review v1'),
    to: 'library',
    back: 'Run',
  },
  { from: 'experiments', leave: button(/^Report for Strict ESLint/), to: 'experiments', back: 'Experiments' },
  { from: 'experiments', leave: button('ui-tokens'), to: 'issues', back: 'Experiments' },
  { from: 'experiments/exp-1', leave: link('coder'), to: 'library', back: 'Experiments' },
  { from: 'blind-tests', leave: button('New blind test'), to: 'blind-tests', back: 'Blind test' },
  { from: 'blind-tests', leave: button('Review results'), to: 'blind-tests', back: 'Blind test' },
  { from: 'runs/orchestrators', leave: exactButton('Setup'), to: 'stages', back: 'Runs' },
  { from: 'managers/run-reliability/overview', leave: link(/^A container sees only/), to: 'designs', back: 'Managers' },
  {
    from: 'designs/design-34',
    open: (page) => page.getByRole('tab', { name: 'Overview' }).click(),
    leave: link('Run reliability'),
    to: 'managers',
    back: 'Designs',
  },
  { from: 'designs/design-12', leave: link(/^ND-18/), to: 'task', back: 'Designs' },
  { from: 'task/tsk-9', leave: link(/^design-31/), to: 'designs', back: 'Task' },
  { from: 'managers', leave: exactButton('Setup'), to: 'project-setup', back: 'Managers' },
  { from: 'managers/run-reliability/settings', leave: link('Project setup'), to: 'project-setup', back: 'Managers' },
  { from: 'managers/run-reliability/plan', leave: link('ND-26'), to: 'boards', back: 'Managers' },
  { from: 'managers/statement-import/questions', leave: button('Full view'), to: 'manager', back: 'Managers' },
  { from: 'manager/statement-import/plan', leave: link('GC-6'), to: 'boards', back: 'Manager' },
  {
    from: 'managers/statement-import/proof',
    leave: link(/^run-\d+$/),
    to: 'run',
    back: 'Managers',
  },
  { from: 'docs/grand-capital/fix%2Fstatement-rounding', leave: link('run-105'), to: 'run', back: 'Project docs' },
  { from: 'designs', leave: link(/^Import statements in several currencies/), to: 'designs', back: 'Designs' },
  {
    from: 'boards/brd-1',
    open: (page) => page.getByRole('button', { name: 'Add Playwright visual smoke test', exact: true }).click(),
    leave: button('Full view'),
    to: 'task',
    back: 'Boards',
  },
  { from: 'task/tsk-4', leave: link('Build standalone component gallery'), to: 'task', back: 'Task' },
  {
    from: 'boards/brd-2',
    leave: (page) => page.getByRole('group', { name: 'Show account names in transfers' }).getByRole('link', { name: 'design-28' }),
    to: 'designs',
    back: 'Boards',
  },
  { from: 'run/run-103/overview', leave: link('design-28'), to: 'designs', back: 'Run' },
  {
    from: 'designs/design-28',
    open: (page) => page.getByRole('tab', { name: 'Text' }).click(),
    leave: link(/^run-\d+$/),
    to: 'run',
    back: 'Designs',
  },
];
