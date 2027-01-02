import type { Page } from '@playwright/test';

export interface PageState {
  name: string;
  route: string;
  open?: (page: Page) => Promise<unknown>;
  modal?: boolean;
  closesOnEscape?: string;
  closesOnResize?: boolean;
}

const press = (name: string | RegExp) => (page: Page) => page.getByRole('button', { name }).first().click();
const tab = (name: string | RegExp) => (page: Page) => page.getByRole('tab', { name }).first().click();

const answerAll = async (page: Page) => {
  await tab(/^Questions/)(page);
  await press(/No, only the project it works on/)(page);
  await press(/It asks you/)(page);
  await press('Send 2 answers')(page);
  await tab(/^History/)(page);
};

const RUN_TABS = ['chat', 'report', 'overview', 'plan', 'stream', 'changes', 'effort', 'issues'];

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#345"/><circle cx="200" cy="150" r="90" fill="#8ac"/></svg>';
const attachFiles = async (page: Page) => {
  await page.getByLabel('Files to attach').evaluate((input: HTMLInputElement, picture) => {
    const files = new DataTransfer();
    files.items.add(new File([picture], 'A screenshot with a long name 2026-12-21 at 16.11.29.svg', { type: 'image/svg+xml' }));
    files.items.add(new File(['GET /api/tasks\nPOST /api/runs\n'], 'requests.txt', { type: 'text/plain' }));
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, PICTURE);
};
const openModels = (agent: string) => async (page: Page) => {
  await page.getByRole('combobox', { name: `${agent} model`, exact: true }).click();
};
const editDescription = async (page: Page) => {
  await page.getByRole('button', { name: 'Edit description' }).press('Enter');
};
const openTask = (page: Page) => page.getByRole('button', { name: 'Add Playwright visual smoke test', exact: true }).click();
const boardView = (name: string) => (page: Page) => page.getByRole('group', { name: 'Board view' }).getByRole('button', { name }).click();
const boardAction = (name: string | RegExp) => async (page: Page) => {
  await press('Board actions')(page);
  await page.getByRole('menuitem', { name }).click();
};

export const pageStates: PageState[] = [
  { name: 'Notes', route: 'notes' },
  { name: 'Notes in reading mode', route: 'notes', open: press('Expand') },
  { name: 'Notes, new note', route: 'notes', open: press('New note'), modal: true },
  { name: 'Notes, new tag', route: 'notes/note-3', open: press('Add tag'), closesOnEscape: '[aria-label="New tag"]' },
  { name: 'Home', route: 'home' },
  { name: 'Home, the tasks of a manager', route: 'home', open: press('Run reliability, 12 tasks') },
  { name: 'Home, a report to approve', route: 'home/report/run-075' },
  { name: 'Home, the questions of a manager', route: 'home/questions/run-reliability' },
  { name: 'Home, a design with questions', route: 'home/design/design-34' },
  { name: 'Home, a design to read', route: 'home/design/design-28' },
  { name: 'Home, the work of the project lead', route: 'home', open: press('Nightdokk lead, 2 queued, 1 failed') },
  { name: 'Designs', route: 'designs' },
  { name: 'Designs, new idea', route: 'designs', open: press('New idea'), modal: true },
  {
    name: 'Designs, nothing found',
    route: 'designs',
    open: (page) => page.getByRole('searchbox', { name: 'Search designs' }).fill('zebra'),
  },
  {
    name: 'Designs, several features',
    route: 'designs',
    open: async (page) => {
      await page.getByRole('combobox', { name: 'Feature' }).click();
      for (const name of ['containers', 'statements']) await page.getByRole('option', { name }).click();
    },
  },
  { name: 'Design, the lines of a task', route: 'designs/design-28/1/12%2C44' },
  { name: 'Design, unknown', route: 'designs/design-999' },
  { name: 'Design with many details', route: 'designs/design-28' },
  { name: 'Run, pictures of a proof', route: 'run/run-103/report', open: press('Computer and phone'), modal: true },
  { name: 'Design, changes since the approval', route: 'designs/design-28', open: press('Show changes') },
  { name: 'Idea', route: 'designs/design-43' },
  { name: 'Idea, discussion with a manager', route: 'designs/design-43', open: press('Start discussion') },
  { name: 'Design, with questions', route: 'designs/design-34' },
  { name: 'Design, questions', route: 'designs/design-34', open: tab(/^Questions/) },
  { name: 'Design, answered questions in the history', route: 'designs/design-34', open: answerAll },
  { name: 'Design of a story without tasks', route: 'designs/design-38' },
  { name: 'Design, mentioned in tickets and designs', route: 'designs/design-12' },
  { name: 'Task, mentions of a design', route: 'task/tsk-13' },
  { name: 'Boards, small tasks', route: 'boards' },
  { name: 'Story with a design', route: 'boards/brd-1', open: press('Full-Page Review & Screenshot Diff') },
  { name: 'Story in full view, with a design', route: 'task/st-4' },
  { name: 'Story without a design', route: 'boards/brd-1', open: press('Modular Feature Architecture') },
  { name: 'Design, accepted proofs', route: 'designs/design-31', open: tab('Text') },
  { name: 'Design, proofs that wait', route: 'designs/design-28', open: tab('Text') },
  { name: 'Design, unchanged parts of two versions', route: 'designs/design-31', open: press('6 parts without changes') },
  {
    name: 'Design, one part at a time',
    route: 'designs/design-31',
    open: async (page) => {
      await tab('Text')(page);
      await press('One part at a time')(page);
    },
  },
  { name: 'Design, large picture', route: 'designs/design-34', open: press('Make the picture Folders large'), modal: true },
  { name: 'Design of a finished story', route: 'designs/design-23' },
  {
    name: 'Story with a design, its tab in the board details',
    route: 'boards/brd-1',
    open: async (page) => {
      await page.getByRole('button', { name: 'Full-Page Review & Screenshot Diff', exact: true }).click();
      await tab('Design')(page);
    },
  },
  { name: 'Design, plan', route: 'designs/design-28', open: tab('Plan') },
  { name: 'Design, history', route: 'designs/design-12', open: tab(/^History/) },
  { name: 'Design of a story closed as won’t do', route: 'designs/design-17' },
  {
    name: 'Design, text of a version',
    route: 'designs/design-28',
    open: async (page) => {
      await press('Show changes')(page);
      await press('Show the text')(page);
    },
  },
  { name: 'Design, idea that mentions another design', route: 'designs/design-41' },
  {
    name: 'Manager, opened from a design',
    route: 'designs/design-34',
    open: async (page) => {
      await tab('Overview')(page);
      await page.getByRole('link', { name: 'Run reliability' }).click();
      await page.getByRole('button', { name: '← Back to Designs' }).waitFor();
    },
  },
  { name: 'Workspace map', route: 'projects', open: press('Workspace map'), closesOnEscape: '.port-map' },
  { name: 'Accounts', route: 'settings/accounts' },
  { name: 'Accounts, signing in with a code', route: 'settings/accounts', open: press('Sign in') },
  {
    name: 'Accounts, a wrong code',
    route: 'settings/accounts',
    open: async (page) => {
      await press('Sign in')(page);
      await page.getByRole('textbox', { name: 'Code or address' }).fill('old');
      await press('Continue')(page);
    },
  },
  {
    name: 'Accounts, signing in to Codex',
    route: 'settings/accounts',
    open: async (page) => {
      await page.goto('/prototype.html?accounts=signed-out#/settings/accounts');
      await page.getByRole('listitem', { name: 'Codex' }).getByRole('button', { name: 'Sign in' }).click();
    },
  },
  { name: 'Accounts, asked before signing out', route: 'settings/accounts', open: press('Sign out'), modal: true },
  {
    name: 'Accounts, one company on',
    route: 'settings/accounts',
    open: async (page) => {
      for (const name of ['Use Codex', 'Use Antigravity']) await page.getByRole('switch', { name }).click();
    },
  },
  { name: 'Provider limits', route: 'projects', open: press('Show provider limits'), closesOnEscape: '[data-popover]' },
  { name: 'Runs, requests', route: 'runs/requests' },
  { name: 'Runs, ready for review', route: 'runs/ready' },
  { name: 'Runs, running', route: 'runs/orchestrators' },
  { name: 'Runs, done', route: 'runs/done' },
  { name: 'Runs, create new', route: 'runs/orchestrators', open: press('Create new'), modal: true },
  { name: 'Runs, manager', route: 'runs/orchestrators', open: press(/^Open .* Manager$/) },
  {
    name: 'Runs, manager on the full screen',
    route: 'runs/orchestrators',
    open: async (page) => {
      await page.getByRole('button', { name: /^Open .* Manager$/ }).click();
      await page.getByRole('button', { name: /^Full screen for / }).click();
    },
  },
  {
    name: 'Runs, list of managers and project leads',
    route: 'runs/orchestrators',
    open: async (page) => {
      await page.getByRole('button', { name: /^Open .* Manager$/ }).click();
      await page.getByRole('combobox', { name: 'Manager to talk to' }).click();
    },
  },
  { name: 'Runs, permission request', route: 'runs/requests/run-110/chat' },
  { name: 'Runs, link a board task', route: 'runs/orchestrators/run-118/overview', open: press('No task'), modal: true },
  ...RUN_TABS.map((name) => ({ name: `Run beside the list, ${name}`, route: `runs/orchestrators/run-104/${name}` })),
  ...RUN_TABS.map((name) => ({ name: `Run in full view, ${name}`, route: `run/run-103/${name}` })),
  { name: 'Finished run, report', route: 'runs/done/run-111/report' },
  { name: 'Finished run, issues', route: 'runs/done/run-111/issues' },
  { name: 'Finished run, approved by the manager', route: 'runs/done/run-096/report' },
  { name: 'Finished run, effort', route: 'runs/orchestrators/run-061/effort' },
  { name: 'Run plan, compared versions', route: 'runs/orchestrators/run-104/plan', open: press('Compare versions') },
  { name: 'Run plan, first version', route: 'runs/orchestrators/run-104/plan', open: press(/^Version 1/) },
  { name: 'Working run, chat', route: 'runs/orchestrators/run-107/chat' },
  { name: 'Working run, effort', route: 'runs/orchestrators/run-107/effort' },
  { name: 'Second finished run, report', route: 'runs/done/run-112/report' },
  { name: 'Run, request changes', route: 'runs/ready/run-103/overview', open: press('Request changes') },
  { name: 'Sessions, active', route: 'sessions/active' },
  { name: 'Sessions, archived', route: 'sessions/archived' },
  {
    name: 'Sessions, every kind',
    route: 'sessions/active',
    open: (page) => page.getByRole('group', { name: 'Kind of session' }).getByRole('button', { name: 'All' }).click(),
  },
  { name: 'Sessions, open session', route: 'sessions/active/session-57/chat' },
  { name: 'Sessions, finished session', route: 'sessions/active/session-58/chat' },
  { name: 'Sessions, agents of runs', route: 'sessions/active/session-104/chat' },
  { name: 'Sessions, agents of runs, archived', route: 'sessions/archived/session-176/chat' },
  { name: 'Session of a run’s agent in full view', route: 'run/session-104' },
  { name: 'Sessions, archive a session', route: 'sessions/active/session-58/chat', open: press('Archive'), modal: true },
  { name: 'Sessions, open archived session', route: 'sessions/archived/desk-2c18/chat' },
  { name: 'Sessions, create new', route: 'sessions/active', open: press('Create new'), modal: true },
  { name: 'Stages', route: 'stages' },
  { name: 'Stages, opened from a profile link', route: 'stages/profile/Low%20cost' },
  { name: 'Stage, work', route: 'stages/work' },
  { name: 'Stage, review', route: 'stages/review' },
  { name: 'Review agent', route: 'stages/rev-design' },
  { name: 'Stage, work, the list of models', route: 'stages/work', open: openModels('Run agent') },
  { name: 'Review agent, the list of models', route: 'stages/rev-diff', open: openModels('Diff & risk summary') },
  { name: 'Models', route: 'settings/models' },
  { name: 'Models, adding a model', route: 'settings/models', closesOnResize: true, open: press('Add a model to row 3') },
  { name: 'Models, adding a project', route: 'settings/models', closesOnResize: true, open: press('Add a project to Lead') },
  {
    name: 'Home, runs wait for a limit',
    route: 'home',
    open: async (page: Page) => {
      await page.goto('/prototype.html?claude=no-limit#/settings/models');
      await press('Remove GPT Astra from Runs, all projects')(page);
      await press('Remove Sonnet from Runs, OrbitAudio')(page);
      await press('Remove row 1')(page);
      await press('Remove row 1')(page);
      await page.evaluate(() => {
        window.location.hash = '#/home';
      });
      await page.getByRole('link', { name: 'Add a fallback' }).waitFor();
    },
  },
  { name: 'Run with a working fallback', route: 'run/run-126/overview' },
  { name: 'Run with a working fallback, effort', route: 'run/run-126/effort' },
  { name: 'Run waiting for the first model', route: 'run/run-127/overview' },
  { name: 'Run waiting for a short limit', route: 'run/run-128/chat' },
  { name: 'Finished run with a fallback review', route: 'run/run-080/report' },
  { name: 'Agents & Skills', route: 'library' },
  { name: 'Skill', route: 'library/design-review' },
  { name: 'Skill, editing instructions', route: 'library/code-review', open: press('Edit instructions') },
  { name: 'Skill, expected agents', route: 'library/code-review', open: press('Change agents') },
  { name: 'Skill, expected areas', route: 'library/design-review', open: press('Change areas') },
  { name: 'Skill without an expectation', route: 'library/repo-search' },
  ...['Story', 'Priority', 'Blocks', 'Status', 'List', 'Timeline'].map((name) => ({
    name: `Boards, ${name}`,
    route: 'boards/brd-1',
    open: boardView(name),
  })),
  { name: 'Boards, Timeline of a long chain', route: 'boards/brd-3', open: boardView('Timeline') },
  {
    name: 'Boards, Timeline with done tasks',
    route: 'boards/brd-1',
    open: async (page: Page) => {
      await boardView('Timeline')(page);
      await press('Show 15 done')(page);
    },
  },
  {
    name: 'Boards, path to a task on the Timeline',
    route: 'boards/brd-3',
    open: async (page: Page) => {
      await boardView('Timeline')(page);
      await page.getByRole('button', { name: 'Paths of ND-63' }).click();
    },
  },
  { name: 'Boards, story details', route: 'boards/brd-1', open: press(/^Modular Feature Architecture/) },
  { name: 'Boards, tasks without a story', route: 'boards/brd-3' },
  { name: 'Boards, board actions', route: 'boards/brd-1', open: press('Board actions'), closesOnEscape: '[data-popover]' },
  { name: 'Boards, archiving a board with its manager', route: 'boards/brd-2', open: boardAction('Archive board'), modal: true },
  { name: 'Boards, new manager of a board', route: 'boards/brd-3', open: boardAction('Add a manager'), modal: true },
  { name: 'Boards, new board', route: 'boards/brd-1', open: boardAction('New board'), closesOnEscape: '[aria-label="New board name"]' },
  { name: 'Boards, archived', route: 'boards/brd-1', open: boardAction(/^Archived boards/) },
  {
    name: 'Boards, task details',
    route: 'boards/brd-1',
    open: openTask,
  },
  {
    name: 'Boards, task comments',
    route: 'boards/brd-1',
    open: async (page: Page) => {
      await openTask(page);
      await page.getByRole('tab', { name: /^Comments/ }).click();
      await page.getByRole('textbox', { name: 'Comment text' }).focus();
    },
  },
  {
    name: 'Boards, task relations',
    route: 'boards/brd-1',
    open: async (page: Page) => {
      await openTask(page);
      await page.getByRole('tab', { name: 'Relations' }).click();
    },
  },
  {
    name: 'Boards, splitting a ticket that has an agent',
    route: 'boards/brd-1',
    open: async (page: Page) => {
      await page.getByRole('button', { name: 'Extract AI Limits header widget' }).first().click();
      await page.getByRole('tab', { name: 'Relations' }).click();
      await page.getByRole('combobox', { name: 'Kind of relation' }).click();
      await page.getByRole('option', { name: 'Parts' }).click();
      await page.getByRole('textbox', { name: 'Title of a new ticket, or a key' }).fill('Move the styles of the widget');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('button', { name: 'Give the agent to the new ticket' }).waitFor();
    },
  },
  {
    name: 'Boards, attached files',
    route: 'boards/brd-1',
    open: async (page: Page) => {
      await openTask(page);
      await attachFiles(page);
    },
  },
  {
    name: 'Boards, versions of a description',
    route: 'boards/brd-1',
    open: async (page: Page) => {
      await openTask(page);
      await page.getByRole('tab', { name: /^Versions/ }).click();
    },
  },
  {
    name: 'Boards, history of a task',
    route: 'boards/brd-1',
    open: async (page: Page) => {
      await openTask(page);
      await page.getByRole('tab', { name: /^History/ }).click();
    },
  },
  { name: 'Run with a plan to approve', route: 'run/run-123/chat' },
  { name: 'Task in full view', route: 'task/tsk-4' },
  { name: 'Task in full view, editing the description', route: 'task/tsk-4', open: editDescription },
  { name: 'Task in full view, renaming', route: 'task/tsk-4', open: press('Add Playwright visual smoke test') },
  { name: 'Task in full view, attached files', route: 'task/tsk-4', open: attachFiles },
  {
    name: 'Task in full view, an attached file',
    route: 'task/tsk-4',
    open: async (page: Page) => {
      await attachFiles(page);
      await page.getByRole('button', { name: 'Open requests.txt' }).click();
    },
    modal: true,
  },
  {
    name: 'Task in full view, versions',
    route: 'task/tsk-4',
    open: async (page: Page) => {
      await page.getByRole('tab', { name: /^Versions/ }).click();
    },
  },
  { name: 'Task in full view, history', route: 'task/tsk-1', open: tab(/^History/) },
  { name: 'Task in full view, its run cancelled', route: 'task/tsk-120' },
  { name: 'Boards, a task with a cancelled run', route: 'boards/brd-2', open: press('Group statement lines by merchant') },
  { name: 'Story in full view', route: 'task/st-1' },
  { name: 'Task of an agent in full view', route: 'task/tsk-10' },
  { name: 'Managers', route: 'managers' },
  { name: 'Managers, archived', route: 'managers', open: tab(/^Archived/) },
  { name: 'Manager, archived', route: 'managers/csv-parser/settings' },
  { name: 'Managers, new manager', route: 'managers', open: press('Create new'), modal: true },
  {
    name: 'Manager, choose an emoji',
    route: 'managers/run-reliability/overview',
    open: press(/^Change the emoji/),
    closesOnEscape: '[data-popover]',
  },
  ...['overview', 'plan', 'log', 'proof', 'questions', 'settings'].map((name) => ({
    name: `Manager, ${name}`,
    route: `managers/statement-import/${name}`,
  })),
  ...['overview', 'plan', 'log', 'proof', 'questions', 'settings'].map((name) => ({
    name: `Manager in full view, ${name}`,
    route: `manager/statement-import/${name}`,
  })),
  { name: 'Manager in full view, unknown', route: 'manager/unknown' },
  { name: 'Manager with regular work, plan', route: 'managers/documentation/plan' },
  { name: 'Manager plan', route: 'managers/run-reliability/plan' },
  { name: 'Project setup', route: 'project-setup/orbit-audio' },
  { name: 'Project setup, adding a skill', route: 'project-setup/nightdokk', open: press('Add a skill to the lead') },
  {
    name: 'Project setup, changing a helper',
    route: 'project-setup/nightdokk',
    open: (page) => page.locator('summary[aria-label="Change Researcher"]').click(),
  },
  { name: 'Project setup, adding a helper agent', route: 'project-setup/nightdokk', open: press('Add helper agent') },
  { name: 'Project setup, unknown project', route: 'project-setup/unknown' },
  { name: 'Projects', route: 'projects' },
  { name: 'Project docs', route: 'docs' },
  { name: 'Project docs, a branch', route: 'docs/grand-capital/fix%2Fstatement-rounding' },
  {
    name: 'Project docs, changes of a branch',
    route: 'docs/grand-capital/fix%2Fstatement-rounding/docs%2Fimport.md',
    open: press('Compare with main'),
  },
  { name: 'Project docs, a document', route: 'docs/grand-capital/main/docs%2Fimport.md' },
  { name: 'Projects, choose an icon', route: 'projects', open: press(/^Nightdokk icon/), modal: true },
  { name: 'Statistics, overview', route: 'statistics/overview' },
  {
    name: 'Statistics, CI wait of one pull request',
    route: 'statistics/overview',
    open: (page) =>
      page
        .getByRole('list', { name: /^CI wait by pull request in/ })
        .getByRole('button')
        .last()
        .click(),
    closesOnEscape: '[data-popover]',
    closesOnResize: true,
  },
  { name: 'Statistics, profiles', route: 'statistics/profiles' },
  { name: 'Project history', route: 'history' },
  { name: 'Project history, rollbacks', route: 'history/rollbacks' },
  { name: 'Project history, what was wrong', route: 'history', open: press(/^Rollback Show the queue/), modal: true },
  { name: 'Statistics, reviews', route: 'statistics/reviews' },
  { name: 'Statistics, review cost', route: 'statistics/reviews/cost' },
  {
    name: 'Statistics, review cost of one bar',
    route: 'statistics/reviews/cost',
    open: (page) =>
      page
        .getByRole('list', { name: /^First reviews in/ })
        .getByRole('button')
        .last()
        .click(),
    closesOnEscape: '[data-popover]',
    closesOnResize: true,
  },
  { name: 'Statistics, review comments', route: 'statistics/reviews/comments' },
  {
    name: 'Statistics, review comments of one bar',
    route: 'statistics/reviews/comments',
    open: (page) =>
      page
        .getByRole('list', { name: /^Number of comments in/ })
        .getByRole('button')
        .last()
        .click(),
    closesOnEscape: '[data-popover]',
  },
  { name: 'Statistics, definitions', route: 'statistics/definitions' },
  { name: 'Statistics, compare', route: 'statistics/compare' },
  { name: 'Blind tests', route: 'blind-tests' },
  { name: 'Blind test, new', route: 'blind-tests/new' },
  { name: 'Blind test, judging', route: 'blind-tests/bt-1' },
  { name: 'Blind test, result', route: 'blind-tests/bt-2' },
  { name: 'Blind test, running', route: 'blind-tests/bt-3' },
  { name: 'Issues', route: 'issues/issues' },
  { name: 'Issues, editing one', route: 'issues/issues', open: press(/^Edit [A-Z]+-/), modal: true },
  { name: 'Issue, create', route: 'issue/new', modal: true },
  { name: 'Issue, edit', route: 'issue/iss-2', modal: true },
  { name: 'Prevention', route: 'issues/tags' },
  {
    name: 'Prevention report',
    route: 'issues/tags',
    open: (page) => page.locator('main:visible tbody tr').first().getByRole('button').last().click(),
  },
  { name: 'Experiments', route: 'experiments' },
  { name: 'Experiments, create', route: 'experiments', open: press('Create experiment'), modal: true },
  { name: 'Experiment report', route: 'experiments', open: press(/^Report for /) },
  { name: 'Settings', route: 'settings' },
  { name: 'Settings, run limits', route: 'settings', open: tab('Run Limits') },
  { name: 'Settings, remote access', route: 'settings/remote-access' },
  { name: 'Settings, remote access with a link', route: 'settings/remote-access', open: press('Connect device') },
  { name: 'Settings, disconnect this device', route: 'settings/remote-access', open: press('Disconnect'), modal: true },
  {
    name: 'Settings, remote access off',
    route: 'settings/remote-access',
    open: (page) => page.getByRole('switch', { name: 'Devices on your home network' }).click(),
  },
  { name: 'Settings, update', route: 'settings/update' },
  { name: 'Settings, update under way', route: 'settings/update', open: press('Update and reload') },
  { name: 'Settings, sounds', route: 'settings', open: tab('Sounds') },
];
