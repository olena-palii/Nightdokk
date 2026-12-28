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
    expect(listed('run-104')).toBeVisible();
    expect(listed('term-91c2')).not.toBeInTheDocument();
    expect(listed('bt-1-r1-v1')).not.toBeInTheDocument();

    fireEvent.click(chip('External'));
    const external = activeCount();
    expect(chip('Internal')).toHaveAttribute('aria-pressed', 'false');
    expect(listed('term-91c2')).toBeVisible();
    expect(listed('run-104')).not.toBeInTheDocument();

    fireEvent.click(chip('Blind tests'));
    const blind = activeCount();
    expect(listed('bt-1-r1-v1')).toBeVisible();
    expect(listed('term-91c2')).not.toBeInTheDocument();

    fireEvent.click(chip('All'));
    for (const id of ['run-104', 'term-91c2', 'bt-1-r1-v1']) expect(listed(id)).toBeVisible();
    expect(listed('mgr-inbox')).not.toBeInTheDocument();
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
    expect(days().slice(0, 2)).toEqual([expect.stringMatching(/^Today/), expect.stringMatching(/^Yesterday/)]);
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

  it('marks a session with uncommitted changes and links its pull request', () => {
    show();
    const dirty = within(screen.getByRole('row', { name: /run-104/ }));
    expect(dirty.getByRole('button', { name: 'Dirty' })).toBeVisible();
    const ready = within(screen.getByRole('row', { name: /run-103/ }));
    expect(ready.getByRole('button', { name: '#218' })).toBeVisible();
    expect(ready.queryByRole('button', { name: 'Dirty' })).not.toBeInTheDocument();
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
