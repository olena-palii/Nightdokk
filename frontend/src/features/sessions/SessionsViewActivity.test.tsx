import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { agentSessionRuns } from '@/domain/agentSessions';
import { chatTab, RunChat } from '@/features/run-chat/RunChat';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { SessionsView } from './SessionsView';

function renderView(selectedRunId: string | null) {
  render(
    <PrototypeStoreProvider>
      <SessionsView
        tab="active"
        selectedRunId={selectedRunId}
        detailTab="chat"
        onTabChange={() => {}}
        onSelectRun={() => {}}
        onDetailTabChange={() => {}}
        onOpenFullPage={() => {}}
        onCreated={() => {}}
      />
    </PrototypeStoreProvider>,
  );
}

describe('SessionsView activity', () => {
  it('shows the current agent and action in the session table', () => {
    renderView(null);
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeVisible();
    const row = screen.getByText('SQLite WAL backup verification under concurrent writes').closest('tr');
    if (!row) throw new Error('Session row missing');
    const activity = within(row);
    expect(activity.getByRole('img', { name: /Opus 5\.6/ })).toBeVisible();
    expect(activity.getByRole('cell', { name: 'Checks · Running hypothesis property tests on backup snapshots' })).toBeVisible();
  });

  it('always shows identity and telemetry in session chat', () => {
    renderView('session-57');
    const header = within(screen.getByLabelText('Current agent'));
    expect(header.getByText('Opus 5.6')).toBeVisible();
    expect(header.getByText('37% context')).toBeVisible();
    expect(header.getByText(/88k · \$0.52/)).toBeVisible();
  });

  it('names the stage of an orchestrator run in its chat, but not on Sessions', () => {
    const run = INITIAL_RUNS.find(({ id }) => id === 'run-104');
    if (!run) throw new Error('No run');
    const header = (session: boolean) => {
      const view = render(
        <PrototypeStoreProvider>
          <RunChat run={run} session={session} onChanges={() => {}} />
        </PrototypeStoreProvider>,
      );
      const text = screen.getByLabelText('Current agent').textContent;
      view.unmount();
      return text;
    };
    expect(header(false)).toContain('Refactor');
    expect(header(true)).not.toContain('Refactor');
  });

  it('counts nothing to answer on the chat of an agent session that waits for a plan', () => {
    const coordinator = agentSessionRuns(INITIAL_RUNS).find(({ agentOf }) => agentOf?.runId === 'run-123');
    if (!coordinator) throw new Error('No session');
    expect(coordinator.status).toEqual({ state: 'waiting_input', reason: 'plan_approval' });
    expect(chatTab(coordinator, false).count).toBeUndefined();
  });

  it('sends you nowhere to answer a permission request of a run that ended', () => {
    const run = INITIAL_RUNS.find(({ id }) => id === 'run-110');
    if (!run) throw new Error('No run');
    render(
      <PrototypeStoreProvider>
        <RunChat run={{ ...run, status: { state: 'cancelled' } }} session={false} onChanges={() => {}} />
      </PrototypeStoreProvider>,
    );
    const request = within(screen.getByRole('group', { name: 'Permission request' }));
    expect(request.getByText('Not answered; the session ended.')).toBeVisible();
  });
});
