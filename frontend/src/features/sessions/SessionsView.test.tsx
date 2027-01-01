import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DetailTab } from '@/domain/detailTabs';
import type { SessionTab } from '@/domain/route';
import { agentSessionRuns } from '@/domain/agentSessions';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { SessionsView } from './SessionsView';

const AGENT_IS_STOPPED = 'The agent is working and will be stopped.';
const CHANGES_ARE_DELETED = 'Changes that are not committed will be deleted.';

function SessionsViewHarness({
  initialSelectedRunId = null,
  initialDetailTab = 'chat',
}: {
  initialSelectedRunId?: string | null;
  initialDetailTab?: DetailTab;
}) {
  const [tab, setTab] = useState<SessionTab>('active');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(initialSelectedRunId);
  const [detailTab, setDetailTab] = useState<DetailTab>(initialDetailTab);
  return (
    <SessionsView
      tab={tab}
      selectedRunId={selectedRunId}
      detailTab={detailTab}
      onTabChange={setTab}
      onSelectRun={(runId, next) => {
        setSelectedRunId(runId);
        if (next) setDetailTab(next);
      }}
      onDetailTabChange={setDetailTab}
      onOpenFullPage={() => {}}
      onCreated={(runId) => {
        setTab('active');
        setSelectedRunId(runId);
      }}
    />
  );
}

const show = () =>
  render(
    <PrototypeStoreProvider>
      <SessionsViewHarness />
    </PrototypeStoreProvider>,
  );

const chip = (name: string) => within(screen.getByRole('group', { name: 'Kind of session' })).getByRole('button', { name });
const openTab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));
const listed = (id: string) => screen.queryByText(id);
const days = () => screen.queryAllByRole('rowheader').map((header) => header.textContent);

describe('SessionsView', () => {
  it('shows one kind of session at a time, first the internal ones, or all of them', () => {
    show();
    const activeCount = () => Number(/\d+$/.exec(screen.getByRole('tab', { name: /^Active/ }).textContent)?.[0]);
    const internal = activeCount();
    expect(chip('Internal')).toHaveAttribute('aria-pressed', 'true');
    expect(listed('session-57')).toBeVisible();
    expect(listed('run-104')).not.toBeInTheDocument();
    expect(listed('term-91c2')).not.toBeInTheDocument();
    expect(listed('session-61')).not.toBeInTheDocument();

    fireEvent.click(chip('External'));
    const external = activeCount();
    expect(chip('Internal')).toHaveAttribute('aria-pressed', 'false');
    expect(listed('term-91c2')).toBeVisible();
    expect(listed('session-57')).not.toBeInTheDocument();

    fireEvent.click(chip('Blind tests'));
    const blind = activeCount();
    expect(listed('session-61')).toBeVisible();
    expect(listed('term-91c2')).not.toBeInTheDocument();

    fireEvent.click(chip('All'));
    for (const id of ['session-57', 'term-91c2', 'session-61']) expect(listed(id)).toBeVisible();
    expect(listed('run-104')).not.toBeInTheDocument();
    expect(listed('mgr-boards')).not.toBeInTheDocument();
    expect(activeCount()).toBe(internal + external + blind);
  });

  it('opens on the kind of the session in the address', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId="term-91c2" />
      </PrototypeStoreProvider>,
    );
    expect(chip('External')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('row', { name: /term-91c2/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps a removed worktree in Archived, grouped by day', () => {
    show();
    fireEvent.click(chip('All'));
    expect(listed('desk-2c18')).not.toBeInTheDocument();
    expect(days()).toEqual([]);

    openTab(/^Archived/);
    expect(listed('desk-2c18')).toBeVisible();
    expect(listed('term-91c2')).not.toBeInTheDocument();
    expect(days()).toEqual([expect.stringMatching(/^Yesterday/)]);

    fireEvent.click(chip('Orchestrator'));
    expect(days().slice(0, 2)).toEqual([expect.stringMatching(/^Today/), expect.stringMatching(/^Yesterday/)]);
  });

  it('lists the sessions of the agents of runs apart, each with its role and a link to its run', () => {
    show();
    fireEvent.click(chip('Orchestrator'));
    expect(listed('session-57')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter sessions' }), { target: { value: 'run-103' } });
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    for (const role of ['Coordinator', 'Reproduce', 'Implement', 'Verify'])
      expect(screen.getByRole('button', { name: `${role} · Add CSV import validation for multi-currency statements` })).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'run-103' })).toHaveLength(4);

    fireEvent.click(chip('All'));
    expect(screen.queryAllByRole('button', { name: 'run-103' })).toEqual([]);
  });

  it('shows the session of a run’s agent read-only', () => {
    show();
    fireEvent.click(chip('Orchestrator'));
    fireEvent.click(screen.getByRole('button', { name: /^Implement · Add CSV import validation/ }));
    const panel = within(screen.getByRole('tabpanel', { name: 'Run details' }));
    expect(panel.getByText(/The verify step failed/)).toBeVisible();
    expect(panel.getByText(/Write to the run’s coordinator instead/)).toBeVisible();
    expect(panel.getByRole('link', { name: 'run-103' })).toHaveAttribute('href', '#/run/run-103/chat');
    expect(screen.queryByRole('textbox', { name: /^Message/ })).not.toBeInTheDocument();
    for (const name of ['Archive', 'Pause', 'Cancel']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    const sections = within(screen.getByRole('tablist', { name: 'Run detail sections' })).getAllByRole('tab');
    expect(sections.map((tab) => tab.textContent)).toEqual(['Chat', 'Stream']);
  });

  it('sends a permission request of an agent session to its run', () => {
    const asking = agentSessionRuns(INITIAL_RUNS).find(
      (session) => session.agentOf?.runId === 'run-110' && session.agentOf.role === 'Coordinator',
    );
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId={asking?.id ?? ''} />
      </PrototypeStoreProvider>,
    );
    const request = within(screen.getByRole('group', { name: 'Permission request' }));
    expect(request.getByText('Answer it in run-110.')).toBeVisible();
    expect(request.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
  });

  it('archives a session, which then can be read but not written to', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId="session-41" />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByRole('textbox', { name: 'Message Session agent' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive session' }));

    expect(screen.queryByRole('textbox', { name: 'Message Session agent' })).not.toBeInTheDocument();
    expect(screen.getByText('Archived · Read-only conversation')).toBeVisible();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Paused');
    for (const name of ['Archive', 'Resume', 'Cancel']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /session-41/ })).not.toBeInTheDocument();
    openTab(/^Archived/);
    expect(screen.getByRole('row', { name: /session-41/ })).toBeVisible();
  });

  it.each([
    { id: 'session-58', session: 'a finished one without changes', warnings: [] },
    { id: 'session-41', session: 'a paused one with changes', warnings: [CHANGES_ARE_DELETED] },
    { id: 'session-57', session: 'a working one with changes', warnings: [AGENT_IS_STOPPED, CHANGES_ARE_DELETED] },
  ])('warns before it archives only of what is true for $session', ({ id, warnings }) => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId={id} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const sentences = within(screen.getByRole('dialog')).getAllByRole('paragraph');
    expect(sentences.map((sentence) => sentence.textContent)).toEqual(['You can’t undo this.', ...warnings]);
  });

  it('goes on with a finished session at your next message, and can archive it while it works', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId="session-58" />
      </PrototypeStoreProvider>,
    );
    const status = () => screen.getByRole('group', { name: 'Run status' });
    expect(status()).toHaveTextContent('Done');
    expect(screen.getByRole('button', { name: 'Archive' })).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Session agent' }), { target: { value: 'Write that task' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(status()).toHaveTextContent('Working');
    expect(screen.getByText('Write that task')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(AGENT_IS_STOPPED)).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Archive session' }));
    expect(status()).toHaveTextContent('Cancelled');
    expect(screen.queryByRole('textbox', { name: 'Message Session agent' })).not.toBeInTheDocument();
  });

  it('takes a message in a cancelled session, which then shows Working', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId="session-57" />
      </PrototypeStoreProvider>,
    );
    const status = () => screen.getByRole('group', { name: 'Run status' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/You can still write to it/)).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel run' }));
    expect(status()).toHaveTextContent('Cancelled');
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Session agent' }), { target: { value: 'Try again' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(status()).toHaveTextContent('Working');
  });

  it('creates an agent session and shows it while it waits for a free agent', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Create new' }));
    expect(dialog.queryByRole('button', { name: 'Orchestrator' })).not.toBeInTheDocument();
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task' }), { target: { value: 'Check the backup script' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Start agent' }));
    expect(screen.getByRole('row', { name: /Check the backup script/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows a new agent even when its kind was off and a search was typed', () => {
    show();
    fireEvent.click(chip('External'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter sessions' }), { target: { value: 'nothing like this' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Create new' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task' }), { target: { value: 'Check the backup script' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Start agent' }));
    expect(chip('Internal')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('row', { name: /Check the backup script/ })).toBeVisible();
  });

  it('marks a session with uncommitted changes', () => {
    show();
    const dirty = within(screen.getByRole('row', { name: /session-57/ }));
    expect(dirty.getByRole('button', { name: 'Dirty' })).toBeVisible();
    const clean = within(screen.getByRole('row', { name: /session-58/ }));
    expect(clean.queryByRole('button', { name: 'Dirty' })).not.toBeInTheDocument();
  });

  it('keeps session messages and drafts across detail tabs', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId="session-57" />
      </PrototypeStoreProvider>,
    );
    const input = screen.getByLabelText('Message Session agent');
    fireEvent.change(input, { target: { value: 'Test a locked database' } });
    fireEvent.click(screen.getByRole('button', { name: 'Interrupt and send' }));
    fireEvent.change(input, { target: { value: 'Save the logs' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    expect(screen.getByText('Test a locked database')).toBeVisible();
    expect(screen.getByText(/I stopped the current action/)).toBeVisible();
    expect(screen.getByLabelText('Message Session agent')).toHaveValue('Save the logs');
  });

  it('corrects an existing worktree link using the task ID', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId="session-57" initialDetailTab="overview" />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Unlink board task' }));
    fireEvent.click(screen.getByRole('button', { name: 'No task' }));
    const search = screen.getByRole('searchbox', { name: 'Search board tasks' });
    fireEvent.change(search, { target: { value: 'tsk-19' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(screen.getByRole('link', { name: 'Audit container mount exclusions' })).toBeVisible();
  });
});
