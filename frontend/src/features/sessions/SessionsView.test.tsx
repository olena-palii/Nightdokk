import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DetailTab } from '@/domain/detailTabs';
import type { SessionTab } from '@/domain/route';
import { PrototypeStoreProvider } from '@/prototype/store';
import { SessionsView } from './SessionsView';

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

const chip = (name: RegExp) => within(screen.getByRole('group', { name: 'Kinds of session' })).getByRole('button', { name });
const openTab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));
const listed = (id: string) => screen.queryByText(id);
const days = () => screen.queryAllByRole('rowheader').map((header) => header.textContent);

describe('SessionsView', () => {
  it('shows sessions started here and elsewhere, and blind tests only when asked', () => {
    show();
    expect(chip(/^Started in Nightdokk/)).toHaveAttribute('aria-pressed', 'true');
    expect(chip(/^Started outside Nightdokk/)).toHaveAttribute('aria-pressed', 'true');
    expect(chip(/^Blind tests/)).toHaveAttribute('aria-pressed', 'false');
    expect(listed('run-104')).toBeVisible();
    expect(listed('term-91c2')).toBeVisible();
    expect(listed('bt-1-r1-v1')).not.toBeInTheDocument();
    expect(listed('mgr-inbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Manager bots/ })).not.toBeInTheDocument();
  });

  it('adds and removes each kind with its chip, in the list and in the tab counts', () => {
    show();
    const activeCount = () => Number(/\d+$/.exec(screen.getByRole('tab', { name: /^Active/ }).textContent)?.[0]);
    const before = activeCount();

    fireEvent.click(chip(/^Started outside Nightdokk/));
    expect(listed('term-91c2')).not.toBeInTheDocument();
    expect(listed('run-104')).toBeVisible();
    expect(activeCount()).toBe(before - 2);

    fireEvent.click(chip(/^Started in Nightdokk/));
    expect(listed('run-104')).not.toBeInTheDocument();
    expect(screen.getByText('Choose at least one kind of session.')).toBeVisible();

    fireEvent.click(chip(/^Blind tests/));
    openTab(/^Archived/);
    fireEvent.click(chip(/^Started in Nightdokk/));
    openTab(/^Active/);
    expect(listed('run-104')).toBeVisible();
    expect(listed('term-91c2')).not.toBeInTheDocument();
  });

  it('keeps a removed worktree in Archived, grouped by day', () => {
    show();
    expect(listed('desk-2c18')).not.toBeInTheDocument();
    expect(days()).toEqual([]);

    openTab(/^Archived/);
    expect(listed('desk-2c18')).toBeVisible();
    expect(listed('term-91c2')).not.toBeInTheDocument();
    expect(days().slice(0, 2)).toEqual([expect.stringMatching(/^Today/), expect.stringMatching(/^Yesterday/)]);
    expect(screen.getByRole('rowheader', { name: /^Today/ })).toHaveAttribute('colspan', '4');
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
    fireEvent.click(chip(/^Started in Nightdokk/));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter sessions' }), { target: { value: 'nothing like this' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Create new' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Task' }), { target: { value: 'Check the backup script' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Start agent' }));
    expect(chip(/^Started in Nightdokk/)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('row', { name: /Check the backup script/ })).toBeVisible();
  });

  it('counts no merge and no gates for a day of sessions that had none', () => {
    show();
    fireEvent.click(chip(/^Started in Nightdokk/));
    openTab(/^Archived/);
    expect(screen.getByRole('rowheader', { name: /^Yesterday/ })).toHaveTextContent(/^Yesterday5m 0s$/);
  });

  it('shows worktree entries with their changes and pull request', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Run' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Branch' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Cost / Time' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Round' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start agent/i })).toBeNull();
    const dirty = screen.getByRole('row', { name: /run-104/ });
    const dirtyRunCell = within(dirty).getByRole('cell', { name: /run-104/ });
    expect(within(dirtyRunCell).getByRole('button', { name: 'Dirty' })).toBeVisible();
    const ready = screen.getByRole('row', { name: /run-103/ });
    const readyRunCell = within(ready).getByRole('cell', { name: /run-103/ });
    expect(readyRunCell).toHaveTextContent(/PR #218\s*\+121 −13/);
    expect(readyRunCell).not.toHaveTextContent(/clean|dirty/i);
    fireEvent.click(dirty);
    expect(within(dirtyRunCell).getByRole('button', { name: 'Dirty' })).toBeVisible();
  });

  it('keeps session messages and drafts across detail tabs', () => {
    render(
      <PrototypeStoreProvider>
        <SessionsViewHarness initialSelectedRunId="run-102" />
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
        <SessionsViewHarness initialSelectedRunId="run-102" initialDetailTab="overview" />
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
