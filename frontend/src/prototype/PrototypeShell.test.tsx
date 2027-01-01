import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from './PrototypeShell';
import { pressBack } from '@/test/pressBack';

describe('PrototypeApp', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '';
  });

  it('leads an old link to the Inbox to the start page', () => {
    window.location.hash = '#/inbox';
    render(<PrototypeApp />);
    expect(window.location.hash).toMatch(/^#\/agents\//);
  });

  it('opens a board plan at once on the Plan tab and returns to the board', async () => {
    window.location.hash = '#/boards/brd-1';
    render(<PrototypeApp />);
    const card = screen.getByRole('group', { name: 'Extract AI Limits header widget' });
    expect(within(card).queryByRole('link', { name: /Download/ })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'PLAN.md' }));
    expect(screen.getByRole('tab', { name: 'Plan', selected: true })).toBeVisible();
    expect(screen.getByRole('list', { name: 'What to do' })).toHaveTextContent('Extract the AI Limits widget from the header');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.queryByRole('region', { name: 'Plan' })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('region', { name: 'Artifacts' })).getByRole('button', { name: 'PLAN.md' }));
    expect(screen.getByRole('tab', { name: 'Plan', selected: true })).toBeVisible();
    await pressBack('← Back to Boards');
    expect(window.location.hash).toBe('#/boards/brd-1');
    expect(screen.getByRole('group', { name: 'Extract AI Limits header widget' })).toBeVisible();
  });

  it('opens the report of a done card instead of its plan', () => {
    window.location.hash = '#/boards/brd-1';
    render(<PrototypeApp />);
    const card = screen.getByRole('group', { name: 'Centralize light/dark palette tokens' });
    expect(within(card).queryByRole('button', { name: 'PLAN.md' })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'REPORT.md' }));
    expect(screen.getByRole('tab', { name: /Report/, selected: true })).toBeVisible();
  });

  it('keeps the approved steps and decisions with a newly queued agent', () => {
    window.location.hash = '#/boards/brd-5';
    render(<PrototypeApp />);
    const card = screen.getByRole('group', { name: 'Fix chime playing twice on wake' });
    fireEvent.click(within(card).getByRole('button', { name: 'Answer' }));
    const answer = (text: string) => {
      fireEvent.change(screen.getByRole('textbox', { name: /^Reply to/ }), { target: { value: text } });
      fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    };
    answer('B) Feature');
    answer('A) Automated tests only');
    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));
    answer('Include the compact layout');
    const plan = within(screen.getByRole('group', { name: 'Plan to approve' }));
    const steps = plan.getAllByRole('listitem').map((step) => step.textContent);
    fireEvent.click(plan.getByRole('button', { name: 'Approve plan' }));
    expect(screen.queryByRole('group', { name: 'Plan to approve' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Plan' }));
    const todo = within(screen.getByRole('list', { name: 'What to do' }));
    expect(todo.getAllByRole('listitem').map((step) => step.textContent)).toEqual(steps);
    const answers = within(screen.getByRole('region', { name: 'Planning answers' }));
    for (const answer of ['B) Feature', 'A) Automated tests only', 'Include the compact layout']) {
      expect(answers.getByText(answer)).toBeVisible();
    }
  });

  it('keeps the active detail tab when switching sessions rows', () => {
    window.location.hash = '#/sessions/active/session-57/chat';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('row', { name: /session-41/ }));
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Close run details' }));
    fireEvent.click(screen.getByRole('row', { name: /session-41/ }));
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();
  });

  it('shows on the overview of a waiting run the finding that blocks it', () => {
    window.location.hash = '#/agents/requests/run-105/overview';
    render(<PrototypeApp />);
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Needs you');
    expect(screen.queryByText('1 blocking finding open')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Review gate' })).toHaveTextContent(
      'Line-item sum drifts from bank footer on >40 converted rows',
    );
  });

  it('opens the session of a step from the Effort of a run, and the run from the session', () => {
    window.location.hash = '#/agents/ready/run-103/effort';
    render(<PrototypeApp />);
    const steps = within(screen.getByRole('region', { name: 'Step times' })).getAllByRole('link', { name: /^session-\d+$/ });
    expect(steps).toHaveLength(3);
    const link = steps[1];
    if (!link) throw new Error('The second step has no session');
    const session = link.textContent;
    fireEvent.click(link);
    expect(window.location.hash).toBe(`#/run/${session}`);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Implement · Add CSV import validation');
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent('The verify step failed');
    const head = screen.getByRole('group', { name: 'Run status' }).closest<HTMLElement>('.run-head-bar');
    if (!head) throw new Error('The session has no head');
    fireEvent.click(within(head).getByRole('link', { name: 'run-103' }));
    expect(window.location.hash).toMatch(/^#\/run\/run-103/);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Add CSV import validation');
  });

  it('links the pull request from the overview and the report of a run', () => {
    window.location.hash = '#/agents/ready/run-103/overview';
    render(<PrototypeApp />);
    const href = 'https://github.com/nightdokk-demo/grand-capital/pull/218';
    expect(screen.getByRole('link', { name: 'PR #218' })).toHaveAttribute('href', href);
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    expect(screen.getByRole('link', { name: 'PR #218' })).toHaveAttribute('href', href);
  });

  it.each([
    ['orchestrators', 'run-114', /run-114/, /run-107/],
    ['done', 'run-111', /run-111/, /run-112/],
  ])('keeps the active detail tab when switching %s rows', (tab, first, firstRow, secondRow) => {
    window.location.hash = `#/agents/${tab}/${first}/chat`;
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('row', { name: secondRow }));
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Close run details' }));
    fireEvent.click(screen.getByRole('row', { name: firstRow }));
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();
    expect(window.location.hash).toBe(`#/agents/${tab}/${first}/overview`);
  });

  it('opens uncommitted Changes from the Dirty label in agents/requests', () => {
    window.location.hash = '#/agents/requests';
    render(<PrototypeApp />);

    const run = within(screen.getByRole('row', { name: /run-104/ }));
    const dirty = run.getByRole('button', { name: 'Dirty' });
    fireEvent.click(dirty);
    expect(screen.getByRole('tab', { name: /^Changes/, selected: true })).toBeVisible();
    expect(window.location.hash).toBe('#/agents/requests/run-104/changes');

    const files = within(screen.getByRole('region', { name: 'Changed files' }));
    const filter = files.getByRole('checkbox', { name: 'Uncommitted changes' });
    expect(filter).toBeChecked();
    expect(files.getByRole('button', { name: 'frontend/src/styles/palette.css' })).toBeVisible();
    expect(files.queryByRole('button', { name: 'frontend/src/ui/Button.tsx' })).not.toBeInTheDocument();
    fireEvent.click(filter);
    fireEvent.click(files.getByRole('button', { name: 'frontend/src/ui/Button.tsx' }));
    expect(screen.getByRole('region', { name: 'Diff of frontend/src/ui/Button.tsx' })).toBeVisible();
    fireEvent.click(dirty);
    expect(filter).toBeChecked();
    expect(screen.getByRole('region', { name: 'Diff of frontend/src/styles/palette.css' })).toBeVisible();
  });

  it('opens uncommitted Changes from the Dirty label in sessions/active', () => {
    window.location.hash = '#/sessions/active';
    render(<PrototypeApp />);

    const session = within(screen.getByRole('row', { name: /session-57/ }));
    fireEvent.click(session.getByRole('button', { name: 'Dirty' }));
    expect(window.location.hash).toBe('#/sessions/active/session-57/changes');
    const files = within(screen.getByRole('region', { name: 'Changed files' }));
    expect(files.getByRole('checkbox', { name: 'Uncommitted changes' })).toBeChecked();
    expect(files.getByRole('button', { name: 'backend/tests/test_backup.py' })).toBeVisible();
  });

  it('shares the draft and sent messages between session details and Full view', async () => {
    window.location.hash = '#/sessions/active/session-57/chat';
    render(<PrototypeApp />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Session agent' }), {
      target: { value: 'Verify the restored index' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Full view' }));
    expect(window.location.hash).toBe('#/run/session-57/chat');
    expect(screen.getByRole('textbox', { name: 'Message Session agent' })).toHaveValue('Verify the restored index');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await pressBack('← Back to Sessions');
    expect(window.location.hash).toBe('#/sessions/active/session-57/chat');
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent('Verify the restored index');
    expect(screen.getByRole('textbox', { name: 'Message Session agent' })).toHaveValue('');
  });

  it('switches the kind of session when a session of another kind opens', () => {
    window.location.hash = '#/sessions/active/term-91c2/chat';
    render(<PrototypeApp />);
    const goTo = (hash: string) =>
      act(() => {
        window.location.hash = hash;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    const kinds = () => within(screen.getByRole('group', { name: 'Kind of session' }));
    const pressed = (name: string) => kinds().getByRole('button', { name, pressed: true });
    fireEvent.click(kinds().getByRole('button', { name: 'Internal' }));
    expect(pressed('Internal')).toBeVisible();

    goTo('#/sessions/active/session-57/chat');
    expect(pressed('Internal')).toBeVisible();
    goTo('#/sessions/active/term-91c2/chat');
    expect(pressed('External')).toBeVisible();
    expect(screen.getByRole('row', { name: /term-91c2/, selected: true })).toBeVisible();

    fireEvent.click(kinds().getByRole('button', { name: 'All' }));
    goTo('#/sessions/active/session-57/chat');
    expect(pressed('All')).toBeVisible();
    expect(screen.getByRole('row', { name: /session-57/, selected: true })).toBeVisible();
  });

  it('returns from the full view to the Archived tab it was opened on', async () => {
    window.location.hash = '#/sessions/archived';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('button', { name: 'External' }));
    fireEvent.click(screen.getByRole('row', { name: /desk-2c18/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Full view' }));
    await pressBack('← Back to Sessions');
    expect(screen.getByRole('tab', { name: /^Archived/, selected: true })).toBeVisible();
    expect(window.location.hash).toBe('#/sessions/archived/desk-2c18/chat');
  });

  it('moves to Active to show an agent created from Archived', () => {
    window.location.hash = '#/sessions/archived';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Create new' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task' }), { target: { value: 'Check the backup script' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Start agent' }));
    expect(screen.getByRole('tab', { name: /^Active/, selected: true })).toBeVisible();
    expect(screen.getByRole('row', { name: /Check the backup script/ })).toHaveAttribute('aria-selected', 'true');
    expect(window.location.hash).toMatch(/^#\/sessions\/active\/session-\d+\/chat$/);
  });

  it('opens an old Sessions address on the Sessions page', () => {
    window.location.hash = '#/agents/sessions/session-57/chat';
    render(<PrototypeApp />);
    expect(screen.getByRole('heading', { name: 'Sessions', level: 1 })).toBeVisible();
    expect(screen.getByRole('tab', { name: /^Active/, selected: true })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Message Session agent' })).toBeVisible();
    expect(window.location.hash).toBe('#/sessions/active/session-57/chat');
  });

  it('resolves the same question from full view and returns to a running agent', async () => {
    window.location.hash = '#/agents/orchestrators/run-105/chat';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('button', { name: /Keep full 6-decimal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Full view' }));
    expect(screen.getByRole('button', { name: /Keep full 6-decimal/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await pressBack('← Back to Agents');
    expect(screen.queryByLabelText('Reply to run-105')).toBeNull();
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent('B) Keep full 6-decimal');
    expect(screen.getByLabelText('Message Coordinator')).toBeVisible();
  });

  it.each(['run-111', 'run-112', 'run-113'])('keeps the merged report for %s in both views', (id) => {
    window.location.hash = `#/agents/orchestrators/${id}/chat`;
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    const report = screen.getByRole('article', { name: 'Agent report' });
    expect(report).toHaveTextContent('Acceptance criteria');
    fireEvent.click(screen.getByRole('button', { name: 'Full view' }));
    expect(window.location.hash).toBe(`#/run/${id}/report`);
    expect(screen.getByRole('article', { name: 'Agent report' }).textContent).toBe(report.textContent);
    expect(screen.queryByRole('button', { name: 'Approve & merge' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Request changes' })).toBeNull();
  });

  it('opens a ready run on Report and preserves its selection across both views', () => {
    window.location.hash = '#/agents/orchestrators/run-115/chat';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    fireEvent.click(screen.getByRole('button', { name: 'B · Transfer details' }));
    fireEvent.click(screen.getByRole('button', { name: 'Full view' }));
    expect(window.location.hash).toBe('#/run/run-115/report');
    expect(screen.getByRole('tab', { name: 'Report', selected: true })).toBeVisible();
    expect(screen.getByRole('button', { name: 'B · Transfer details', pressed: true })).toBeVisible();
  });

  it('opens an active run in Chat and a ready run in Report from a bare link', () => {
    window.location.hash = '#/run/run-107';
    const first = render(<PrototypeApp />);
    expect(screen.getByRole('tab', { name: 'Chat', selected: true })).toBeVisible();
    first.unmount();
    window.location.hash = '#/run/run-103';
    render(<PrototypeApp />);
    expect(screen.getByRole('tab', { name: 'Report', selected: true })).toBeVisible();
  });

  it('opens the final report from Ready', () => {
    window.location.hash = '#/agents/ready';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('row', { name: /run-103/ }));
    expect(screen.getByRole('tab', { name: 'Report', selected: true })).toBeVisible();
  });

  it("opens the linked board and focuses the run's task from Overview", async () => {
    window.location.hash = '#/agents/orchestrators/run-103/overview';
    render(<PrototypeApp />);
    const title = 'Reject mixed-currency CSV rows';
    const link = screen.getByRole('link', { name: title });
    expect(link).toHaveAttribute('href', '#/boards/brd-2/tsk-5');
    fireEvent.click(link);
    expect(await screen.findByRole('group', { name: title })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Statement Importer' })).toHaveAttribute('aria-selected', 'true');
  });

  it("shows the focused project's name and chosen icon on the workspace map", () => {
    render(<PrototypeApp />);
    const map = screen.getByRole('button', { name: 'Workspace map' });
    fireEvent.click(map);
    const nav = () => within(screen.getByRole('navigation', { name: 'Main' }));
    fireEvent.click(nav().getByRole('button', { name: 'Projects' }));
    fireEvent.click(screen.getByRole('button', { name: 'GrandCapital' }));
    fireEvent.click(map);
    expect(nav().getByText('GrandCapital')).toBeInTheDocument();
    expect(nav().getByRole('img', { name: 'Chart Line' })).toBeInTheDocument();
    fireEvent.click(map);
    fireEvent.click(screen.getByRole('button', { name: 'GrandCapital icon: Chart Line' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rocket' }));
    fireEvent.click(map);
    expect(nav().getByRole('img', { name: 'Rocket' })).toBeInTheDocument();
    fireEvent.click(map);
    fireEvent.click(screen.getByRole('button', { name: 'OrbitAudio' }));
    fireEvent.click(map);
    expect(nav().getByRole('img', { name: 'Headphones' })).toBeInTheDocument();
    fireEvent.click(map);
    fireEvent.click(screen.getByRole('button', { name: 'GrandCapital' }));
    fireEvent.click(map);
    expect(nav().getByRole('img', { name: 'Rocket' })).toBeInTheDocument();
    fireEvent.click(map);
    fireEvent.click(screen.getByRole('button', { name: 'All projects' }));
    fireEvent.click(map);
    expect(nav().getByText('Workspace map')).toBeInTheDocument();
  });

  it('closes the map after navigation and returns focus on Escape', () => {
    render(<PrototypeApp />);
    const trigger = screen.getByRole('button', { name: 'Workspace map' });
    fireEvent.click(trigger);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Agents' }));
    expect(screen.getByRole('heading', { name: 'Agents' })).toBeVisible();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    fireEvent.keyDown(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Projects' }), {
      key: 'Escape',
    });
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  });

  it('keeps the workspace consistent across project selections', () => {
    render(<PrototypeApp />);

    expect(screen.getByRole('group', { name: 'Provider limits' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Boards' })).toBeInTheDocument();

    expect(document.documentElement).not.toHaveAttribute('data-palette');

    fireEvent.click(screen.getByRole('button', { name: 'OrbitAudio' }));
    expect(document.documentElement).not.toHaveAttribute('data-palette');

    expect(document.documentElement.style.getPropertyValue('--token-accent')).toBe('');
    expect(screen.getByRole('button', { name: 'OrbitAudio' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Nightdokk' }));
    expect(screen.getByRole('button', { name: 'Nightdokk' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'OrbitAudio' })).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement).not.toHaveAttribute('data-palette');

    fireEvent.click(screen.getByRole('button', { name: 'All projects' }));
    expect(document.documentElement).not.toHaveAttribute('data-palette');

    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
  });

  it('clears the unread count of a board when its chat opens', () => {
    render(<PrototypeApp />);

    const boardsNav = screen.getByRole('button', { name: 'Boards' });
    expect(boardsNav).toHaveTextContent('10');
    fireEvent.click(boardsNav);

    expect(screen.getByRole('tab', { name: 'Prototype Refactor' })).toHaveTextContent('1');
    const releaseTab = screen.getByRole('tab', { name: 'Release v0.2' });
    expect(releaseTab).toHaveTextContent('1');
    expect(screen.getByRole('tab', { name: 'Statement Importer' })).toHaveTextContent('4');
    fireEvent.click(releaseTab);

    fireEvent.click(screen.getByRole('button', { name: 'Open Nightdokk lead' }));
    expect(screen.getByRole('tab', { name: 'Release v0.2' })).not.toHaveTextContent('1');
    expect(screen.getByRole('button', { name: 'Boards' })).toHaveTextContent('9');

    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Prevention' }));
    expect(screen.getByRole('heading', { name: 'Prevention', level: 1 })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Improvement loop' })).getByText('came back')).toBeInTheDocument();
  });

  it('returns to the exact previous page and board from Full-Page Review', async () => {
    render(<PrototypeApp />);

    fireEvent.click(screen.getByRole('button', { name: 'Boards' }));
    const statementTab = screen.getByRole('tab', { name: 'Statement Importer' });
    fireEvent.click(statementTab);
    expect(statementTab).toHaveAttribute('aria-selected', 'true');

    const card = screen.getByLabelText('Reject mixed-currency CSV rows');
    fireEvent.click(within(card).getByRole('button', { name: 'Review ready' }));
    expect(
      screen.getByRole('heading', {
        name: 'Add CSV import validation for multi-currency statements',
        level: 1,
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    expect(window.location.hash).toBe('#/run/run-103/effort');

    await pressBack('← Back to Boards');
    expect(screen.getByRole('tab', { name: 'Statement Importer' })).toHaveAttribute('aria-selected', 'true');
  });

  it('syncs experiment report project filter with header project selection', () => {
    render(<PrototypeApp />);

    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Experiments' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Report for Strict ESLint + palette token lint before reviewer handoff',
      }),
    );
    fireEvent.click(screen.getByRole('tab', { name: /Issues/ }));
    expect(screen.getByText('Affected Issues (6)')).toBeInTheDocument();

    const headerFilter = screen.getByRole('group', { name: 'Project filter' });
    fireEvent.click(within(headerFilter).getByRole('button', { name: 'GrandCapital' }));
    expect(screen.getByText('Affected Issues (0)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Runs/ }));
    expect(screen.getByText('Related Runs (17)')).toBeInTheDocument();

    fireEvent.click(within(headerFilter).getByRole('button', { name: 'All projects' }));
    expect(screen.getByText('Related Runs (42)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Issues/ }));
    expect(screen.getByText('Affected Issues (6)')).toBeInTheDocument();
  });

  it('lists ready runs in the Ready tab and opens review details on click', () => {
    window.location.hash = '#/agents/ready';
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('row', { name: /Show account names/ }));
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent(/Round \d+ \/ \d+/);
    expect(screen.getByRole('button', { name: 'Full view' })).toBeVisible();
  });

  it('lets a run past its round limit, or stops one at its budget, from the Requests tab', () => {
    window.location.hash = '#/agents/requests';
    render(<PrototypeApp />);
    const statusOf = (runId: string) => {
      act(() => {
        window.location.hash = `#/agents/orchestrators/${runId}/overview`;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      return screen.getByRole('group', { name: 'Run status' });
    };
    fireEvent.click(screen.getByText('run-117'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue with one more round' }));
    expect(screen.queryByText('run-117')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('run-118'));
    fireEvent.click(screen.getByRole('button', { name: 'Stop the run' }));
    expect(screen.queryByText('run-118')).not.toBeInTheDocument();
    expect(statusOf('run-117')).toHaveTextContent('Round 4 / 4 · Working');
    expect(statusOf('run-118')).toHaveTextContent('Cancelled');
  });

  it('starts on Requests when something waits for you', () => {
    window.location.hash = '';
    render(<PrototypeApp />);
    expect(screen.getByRole('tab', { name: /^Requests/, selected: true })).toBeVisible();
  });

  it('shows the same numbers in the mast, on Agents in the sidebar and on the tabs', () => {
    window.location.hash = '#/agents/requests';
    render(<PrototypeApp />);
    const count = (name: RegExp) => Number(/\d+$/.exec(screen.getByRole('tab', { name }).textContent)?.[0]);
    const requests = count(/^Requests/);
    const ready = count(/^Ready for review/);
    expect(screen.getByRole('button', { name: `${String(requests)} requests` })).toBeVisible();
    expect(screen.getByRole('button', { name: `${String(ready)} ready` })).toBeVisible();
    const agents = within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Agents' });
    expect(agents).toHaveTextContent(String(requests + ready));
  });
});
