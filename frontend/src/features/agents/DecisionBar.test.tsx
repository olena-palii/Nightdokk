import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DetailTab } from '@/domain/detailTabs';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsView } from './AgentsView';

function Harness({ runId }: { runId: string }) {
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  return (
    <AgentsView
      onOpenSetup={() => {}}
      tab="orchestrators"
      selectedRunId={runId}
      detailTab={detailTab}
      onTabChange={() => {}}
      onSelectRun={() => {}}
      onDetailTabChange={setDetailTab}
      onOpenFullPage={() => {}}
    />
  );
}

const open = (runId: string) =>
  render(
    <PrototypeStoreProvider>
      <Harness runId={runId} />
    </PrototypeStoreProvider>,
  );

describe('the decision bar of the run panel', () => {
  it('raises a reached limit with one click and shows each choice once', () => {
    open('run-118');
    expect(screen.getAllByRole('button', { name: 'Stop the run' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Raise to 6.00M tokens and continue' }));
    expect(screen.queryByRole('button', { name: 'Stop the run' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Working');
    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    expect(document.body).toHaveTextContent('6.00M tokens');
  });

  it('keeps the review form closed until you ask to request changes', () => {
    open('run-103');
    expect(screen.queryByRole('textbox', { name: 'Review comment' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Approve & merge' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    expect(screen.getByRole('textbox', { name: 'Review comment' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByRole('textbox', { name: 'Review comment' })).not.toBeInTheDocument();
  });

  it('takes a question to the chat, where the answer is written', () => {
    open('run-104');
    fireEvent.click(screen.getByRole('button', { name: 'Answer in chat' }));
    expect(screen.getByRole('tab', { name: /^Chat/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('region', { name: 'Run note' })).not.toBeInTheDocument();
  });

  it('asks nothing of you while an agent resolves a conflict and answers comments', () => {
    open('run-114');
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Working');
    expect(document.body).toHaveTextContent('Merging main and answering 2 review comments');
    expect(screen.queryByRole('region', { name: /^(Decision|Run note)$/ })).not.toBeInTheDocument();
  });

  it('sends a conflict back to work with one button and offers no merge until it is fixed', () => {
    open('run-115');
    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fix conflict' }));
    expect(screen.getAllByText('Merging main and resolving the conflict').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    expect(screen.getByRole('region', { name: 'Timeline events' })).toHaveTextContent('Merge main and resolve the conflict');
  });
});
