import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsView } from './AgentsView';

function renderView(tab: 'orchestrators', selectedRunId: string | null) {
  render(
    <PrototypeStoreProvider>
      <AgentsView
        onOpenSetup={() => {}}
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
  it('shows the current stage and context in the orchestrator chat', () => {
    renderView('orchestrators', 'run-104');
    const header = screen.getByLabelText('Current agent');
    expect(header).toHaveTextContent('Refactor');
    expect(header).toHaveTextContent('68% context');
  });
});
