import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { AgentsManagerBot } from './AgentsManagerBot';

function renderBot(activeRunId: string | null) {
  render(
    <PrototypeStoreProvider>
      <AgentsManagerBot activeRunId={activeRunId} defaultOpen />
    </PrototypeStoreProvider>,
  );
}

function ask(text: string) {
  fireEvent.change(screen.getByLabelText('Ask Agents Manager'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
}

describe('AgentsManagerBot', () => {
  it('answers about all agents and replies to a named run', () => {
    renderBot(null);
    expect(screen.getByText('15 need you')).toBeInTheDocument();
    expect(screen.getByText('4 running · 15 need you')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Costs' }));
    expect(screen.getByText(/Close to its limit: run-102/)).toBeInTheDocument();

    ask('pause');
    expect(screen.getByText(/Open a run first, or name it/)).toBeInTheDocument();

    ask('reply run-105: B, the same as run-104');
    expect(screen.getByText('Sent your reply to run-105. It is working again.')).toBeInTheDocument();
    expect(screen.getByText('14 need you')).toBeInTheDocument();
  });

  it('leaves a plan to approve in the chat of its run', () => {
    renderBot(null);
    ask('reply run-123: skip dark mode');
    expect(screen.getByText(/run-123 has a plan to approve/)).toBeInTheDocument();
    expect(screen.getByText('15 need you')).toBeInTheDocument();
    ask('reply run-122: B');
    expect(screen.getByText('Sent your answer to run-122. It goes on with the plan.')).toBeInTheDocument();
  });

  it('focuses on the open run and leaves merging to you', () => {
    renderBot('run-103');
    fireEvent.click(screen.getByRole('button', { name: 'Why sent back?' }));
    expect(screen.getByText(/Two parser tests failed on empty rows/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ready to merge?' }));
    expect(screen.getByText(/Nothing blocks PR #218.*Merging is your decision/)).toBeInTheDocument();

    ask('request changes: Name the column in the error');
    expect(screen.getByText(/Sent run-103 back to Implement/)).toBeInTheDocument();
    ask('Is it ready to merge?');
    expect(screen.getByText(/PR #218 is not ready to merge/)).toBeInTheDocument();
  });

  it.each([
    ['run-115', /Merge main and resolve the conflict\.\s+Rename the column/],
    ['run-103', /(?<!conflict\.\s+)Rename the column/],
  ])('resolves a conflict of %s in the same round as the changes you ask for', (runId, reason) => {
    renderBot(runId);
    ask('request changes: Rename the column');
    fireEvent.click(screen.getByRole('button', { name: 'Why sent back?' }));
    const answer = screen.getAllByText(/Rename the column/).at(-1);
    expect(answer).toHaveTextContent(reason);
  });

  it('pauses and resumes the open run', () => {
    renderBot('run-102');
    ask('pause');
    expect(screen.getByText(/Paused run-102/)).toBeInTheDocument();
    ask('pause');
    expect(screen.getByText(/run-102 is not running/)).toBeInTheDocument();
    ask('resume');
    expect(screen.getByText('run-102 is running again.')).toBeInTheDocument();
  });
});
