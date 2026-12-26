import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsView } from './AgentsView';

function renderView(tab: 'sessions' | 'orchestrators', selectedRunId: string | null) {
  render(
    <PrototypeStoreProvider>
      <AgentsView
        tab={tab}
        selectedRunId={selectedRunId}
        detailTab="chat"
        onTabChange={() => {}}
        onSelectRun={() => {}}
        onDetailTabChange={() => {}}
        onOpenFullPage={() => {}}
      />
    </PrototypeStoreProvider>,
  );
}

describe('AgentsView activity', () => {
  it('shows the current agent and action in the session table', () => {
    renderView('sessions', null);
    expect(screen.getByRole('columnheader', { name: 'Activity' })).toBeVisible();
    const row = screen.getByText('SQLite WAL backup verification under concurrent writes').closest('tr');
    if (!row) throw new Error('Session row missing');
    const activity = within(row);
    expect(activity.getByText('Opus 5.6')).toBeVisible();
    expect(activity.getByText('autonomous')).toBeVisible();
    expect(activity.getByText('Running hypothesis property tests on backup snapshots')).toBeVisible();
  });

  it('always shows identity and telemetry in session chat', () => {
    renderView('sessions', 'run-102');
    expect(screen.queryByRole('columnheader', { name: 'Activity' })).not.toBeInTheDocument();
    const header = within(screen.getByLabelText('Current agent'));
    expect(header.getByText('Opus 5.6')).toBeVisible();
    expect(header.getByText('37% context')).toBeVisible();
    expect(header.getByText(/88k · \$0.52/)).toBeVisible();
  });

  it('omits orchestrator stages from Sessions', () => {
    renderView('sessions', 'run-104');
    const header = screen.getByLabelText('Current agent');
    expect(header).toHaveTextContent('68% context');
    expect(header).not.toHaveTextContent('Refactor');
    expect(header).not.toHaveTextContent('Implement');
  });

  it('shows the current stage and context in the orchestrator chat', () => {
    renderView('orchestrators', 'run-104');
    const header = screen.getByLabelText('Current agent');
    expect(header).toHaveTextContent('Refactor');
    expect(header).toHaveTextContent('68% context');
  });
});
